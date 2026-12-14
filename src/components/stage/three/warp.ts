import * as THREE from "three"

/**
 * アバターの材質に差し込む、ワープで消える/現れる演出。足元から頭へ、細かい立方体の単位で
 * 欠けていき、欠ける縁を光らせる。スキンメッシュは三角形を分解できない(PolyDissolve は
 * 静的なメッシュ向け)ため、画素側で抜く
 */
export class AvatarWarp {
  private readonly uniforms = {
    uWarp: { value: 0 },
    uWarpRise: { value: 1 },
    uWarpBase: { value: 0 },
    uWarpHeight: { value: 1.6 },
    uWarpGlow: { value: new THREE.Color() },
  }
  private readonly patched = new Set<THREE.Material>()

  constructor(
    private readonly root: THREE.Object3D,
    height: number,
  ) {
    this.uniforms.uWarpHeight.value = height
    root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      // アウトラインも別の材質として並んでいる。抜かないと黒い輪郭だけが残る
      for (const material of materials) this.patch(material)
    })
  }

  /** amount: 0 で全身が見え、1 で消えきる。appearing は現れる向き(足元から先に戻る) */
  set(amount: number, appearing: boolean, base: number) {
    this.uniforms.uWarp.value = amount
    this.uniforms.uWarpRise.value = appearing ? 0 : 1
    this.uniforms.uWarpBase.value = base
    this.root.visible = amount < 1
  }

  setColor(glow: THREE.Color) {
    this.uniforms.uWarpGlow.value.copy(glow)
  }

  private patch(material: THREE.Material) {
    if (this.patched.has(material)) return
    this.patched.add(material)
    const original = material.onBeforeCompile
    const uniforms = this.uniforms
    material.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
      original.call(this, shader, renderer)
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWarpPos;")
        .replace(
          "#include <skinning_vertex>",
          "#include <skinning_vertex>\n  vWarpPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        )
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${WARP_FRAGMENT_PARS}`)
        .replace("#include <dithering_fragment>", `#include <dithering_fragment>\n${WARP_FRAGMENT}`)
    }
    const key = material.customProgramCacheKey.bind(material)
    material.customProgramCacheKey = () => `${key()}|warp`
    material.needsUpdate = true
  }
}

const WARP_FRAGMENT_PARS = /* glsl */ `
  uniform float uWarp;
  uniform float uWarpRise;
  uniform float uWarpBase;
  uniform float uWarpHeight;
  uniform vec3 uWarpGlow;
  varying vec3 vWarpPos;
`

// MToon は gl_FragColor を書いた後の postCorrection() の中に dithering_fragment があるため、
// ここで色を足せば最終の色に効く
const WARP_FRAGMENT = /* glsl */ `
  if (uWarp > 0.0) {
    float h = clamp((vWarpPos.y - uWarpBase) / uWarpHeight, 0.0, 1.0);
    vec3 cell = floor(vWarpPos * 34.0);
    float n = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float v = mix(mix(1.0 - h, h, uWarpRise), n, 0.38);
    float edge = uWarp * 1.32 - 0.16;
    if (v < edge) discard;
    float band = 1.0 - smoothstep(0.0, 0.06, v - edge);
    float scan = 0.55 + 0.45 * sin(vWarpPos.y * 190.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uWarpGlow, min(uWarp * 1.4, 0.6) * scan);
    gl_FragColor.rgb += uWarpGlow * band * 1.2;
  }
`

const SHELL_VERTEX = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  void main() {
    vLocal = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

// 球の表面を流れる光の筋。緯線を時間でうねらせ、縁(フレネル)ほど明るくする
const SHELL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uAmount;
  uniform vec3 uColor;
  uniform vec3 uHot;
  varying vec3 vLocal;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  void main() {
    vec3 p = normalize(vLocal);
    float rim = 1.0 - abs(dot(normalize(vNormalV), vViewDir));
    float ang = atan(p.z, p.x);
    float wave = p.y + 0.16 * sin(ang * 2.0 + uTime * 5.0) + 0.08 * sin(ang * 5.0 - uTime * 7.0);
    float lines = pow(abs(sin(wave * 9.0 + uTime * 2.0)), 24.0);
    float swirl = 0.5 + 0.5 * sin(ang * 3.0 + p.y * 4.0 - uTime * 6.0);
    float a = (pow(rim, 2.2) * 0.9 + lines * (0.25 + 0.6 * rim) * swirl + 0.06) * uAmount;
    vec3 col = mix(uColor, uHot, pow(rim, 4.0) * 0.6 + lines * 0.3);
    gl_FragColor = vec4(col * a, 1.0);
  }
`

const SPARK_VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform float uSpread;
  uniform float uSize;
  varying float vFade;
  void main() {
    float ang = aSeed.x * 6.2832 + uTime * (1.5 + aSeed.y * 2.5);
    float r = uSpread * (0.35 + aSeed.z * 0.75);
    vec3 p = vec3(cos(ang) * r, (aSeed.w - 0.5) * 2.0 * r * 0.9, sin(ang) * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vFade = 0.4 + 0.6 * fract(aSeed.y * 13.7 + uTime * 3.0);
    gl_PointSize = uSize * (0.5 + aSeed.z) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const SPARK_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAmount;
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vFade * uAmount;
    gl_FragColor = vec4(uColor * a, 1.0);
  }
`

const SPARK_COUNT = 90

function createGlowTexture() {
  const size = 64
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.25, "rgba(255,255,255,0.55)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

/** 球が広がる/縮む見た目を決める値。WarpBurst の各段で書き換える */
interface BurstLook {
  shell: number
  shellAmount: number
  core: number
  coreAmount: number
  spread: number
  sparkAmount: number
}

/**
 * ワープの光。消える時は光の球が膨らんでから一点に縮み、光の粒になって通路を走り、
 * 着いた先で再び球として開いてアバターを出す。加算合成で深度を書かない(アバターを隠さない)
 */
export class WarpBurst {
  readonly group = new THREE.Group()
  private readonly shell: THREE.Mesh
  private readonly shellMaterial: THREE.ShaderMaterial
  private readonly core: THREE.Sprite
  private readonly coreMaterial: THREE.SpriteMaterial
  private readonly sparks: THREE.Points
  private readonly sparkMaterial: THREE.ShaderMaterial
  private readonly disposables: Array<{ dispose(): void }> = []
  /** 球の中心の高さ(m、足元から) */
  private center = 0.9

  constructor() {
    const shellGeometry = new THREE.IcosahedronGeometry(1, 5)
    this.shellMaterial = new THREE.ShaderMaterial({
      vertexShader: SHELL_VERTEX,
      fragmentShader: SHELL_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uAmount: { value: 0 },
        uColor: { value: new THREE.Color() },
        uHot: { value: new THREE.Color() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    this.shell = new THREE.Mesh(shellGeometry, this.shellMaterial)
    this.shell.renderOrder = 3

    const glow = createGlowTexture()
    this.coreMaterial = new THREE.SpriteMaterial({
      map: glow,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.core = new THREE.Sprite(this.coreMaterial)
    this.core.renderOrder = 3

    const seeds = new Float32Array(SPARK_COUNT * 4)
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
    const sparkGeometry = new THREE.BufferGeometry()
    sparkGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARK_COUNT * 3), 3))
    sparkGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4))
    this.sparkMaterial = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpread: { value: 1 },
        uSize: { value: 26 },
        uColor: { value: new THREE.Color() },
        uAmount: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.sparks = new THREE.Points(sparkGeometry, this.sparkMaterial)
    this.sparks.frustumCulled = false
    this.sparks.renderOrder = 3

    this.group.add(this.shell, this.core, this.sparks)
    this.group.visible = false
    this.disposables.push(shellGeometry, this.shellMaterial, glow, this.coreMaterial, sparkGeometry, this.sparkMaterial)
  }

  setColors(glow: THREE.Color, hot: THREE.Color) {
    ;(this.shellMaterial.uniforms.uColor.value as THREE.Color).copy(glow)
    ;(this.shellMaterial.uniforms.uHot.value as THREE.Color).copy(hot)
    this.coreMaterial.color.copy(hot)
    ;(this.sparkMaterial.uniforms.uColor.value as THREE.Color).copy(glow)
  }

  /** 球の中心の高さ。アバターの胸のあたりに合わせる */
  setCenter(height: number) {
    this.center = height
  }

  hide() {
    this.group.visible = false
  }

  /** 消える: k は 0〜1。膨らんで(〜0.55)から一点へ縮む */
  vanish(k: number, at: THREE.Vector3, time: number) {
    const grow = THREE.MathUtils.smoothstep(k, 0, 0.55)
    const shrink = THREE.MathUtils.smoothstep(k, 0.55, 1)
    this.apply(at, time, {
      shell: THREE.MathUtils.lerp(0.25, 0.8, grow) * (1 - shrink * 0.97),
      shellAmount: grow * (1 - shrink * 0.6),
      core: 0.25 + 0.35 * shrink,
      coreAmount: 0.3 + 0.7 * k,
      spread: THREE.MathUtils.lerp(1.3, 0.12, k),
      sparkAmount: Math.min(k * 3, 1),
    })
  }

  /** 通路を走る光の粒 */
  carry(at: THREE.Vector3, time: number) {
    this.apply(at, time, { shell: 0.06, shellAmount: 0.8, core: 0.45, coreAmount: 1, spread: 0.18, sparkAmount: 0.8 })
  }

  /** 現れる: k は 0〜1。一点から球として開き、外へ抜けながら薄れる */
  appear(k: number, at: THREE.Vector3, time: number) {
    const open = THREE.MathUtils.smoothstep(k, 0, 0.35)
    const fade = THREE.MathUtils.smoothstep(k, 0.35, 1)
    this.apply(at, time, {
      shell: THREE.MathUtils.lerp(0.06, 0.85, open) + 0.2 * fade,
      shellAmount: (0.4 + 0.6 * open) * (1 - fade) * (1 - fade),
      core: 0.45 + 0.6 * open,
      coreAmount: 1 - THREE.MathUtils.smoothstep(k, 0.1, 0.6),
      spread: THREE.MathUtils.lerp(0.18, 1.7, open * 0.5 + fade * 0.5),
      sparkAmount: 1 - fade,
    })
  }

  private apply(at: THREE.Vector3, time: number, look: BurstLook) {
    this.group.visible = true
    this.group.position.set(at.x, at.y + this.center, at.z)
    this.shell.scale.set(look.shell * 0.8, look.shell, look.shell * 0.8)
    this.shell.visible = look.shellAmount > 0.001
    this.shellMaterial.uniforms.uTime.value = time
    this.shellMaterial.uniforms.uAmount.value = look.shellAmount
    this.core.scale.setScalar(look.core)
    this.coreMaterial.opacity = look.coreAmount
    this.sparkMaterial.uniforms.uTime.value = time
    this.sparkMaterial.uniforms.uSpread.value = look.spread
    this.sparkMaterial.uniforms.uAmount.value = look.sparkAmount
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
  }
}
