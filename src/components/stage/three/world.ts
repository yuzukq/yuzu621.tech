import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"

export interface WorldPalette {
  accent: THREE.Color
  accent2: THREE.Color
  ink: THREE.Color
  bg: THREE.Color
  isDark: boolean
}

export function readPalette(): WorldPalette {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) =>
    new THREE.Color((style.getPropertyValue(name) || fallback).trim())
  return {
    accent: color("--accent", "#39c5bb"),
    accent2: color("--accent-2", "#e12885"),
    ink: color("--ink", "#e4eceb"),
    bg: color("--bg", "#0c1214"),
    isDark: document.documentElement.dataset.world !== "daily",
  }
}

const FLOOR_SIZE = 80
const KEYCAP_COUNT = 28

const floorVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// 背景は透明(ページの地色)のまま、グリッド線だけを描く。遠方とアバターの足元から
// 離れるほど薄くして、床の端やモアレが見えないようにする
const floorFragment = /* glsl */ `
  uniform vec3 uLine;
  uniform vec3 uGlow;
  uniform vec3 uFocus;
  uniform float uOpacity;
  uniform float uTime;
  varying vec3 vWorld;

  float gridLine(vec2 p, float cell, float width) {
    vec2 g = abs(fract(p / cell - 0.5) - 0.5) / fwidth(p / cell);
    return 1.0 - min(min(g.x, g.y) / width, 1.0);
  }

  void main() {
    vec2 p = vWorld.xz;
    float minor = gridLine(p, 0.5, 1.0) * 0.35;
    float major = gridLine(p, 2.0, 1.4);
    float d = distance(p, uFocus.xz);
    float fade = exp(-d * 0.16);
    float ring = smoothstep(0.12, 0.0, abs(d - 1.1 - sin(uTime * 0.8) * 0.05)) * 0.35;
    float a = max(minor, major) * fade + ring * exp(-d * 0.5);
    vec3 col = mix(uLine, uGlow, ring);
    gl_FragColor = vec4(col, a * uOpacity);
    #include <colorspace_fragment>
  }
`

function createShadowTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, "rgba(0,0,0,0.55)")
  gradient.addColorStop(0.5, "rgba(0,0,0,0.25)")
  gradient.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

interface Keycap {
  base: THREE.Vector3
  phase: number
  spin: THREE.Vector3
  scale: number
}

// 毎回同じ配置にする(リロードのたびに背景が変わると、アバターの立ち位置との
// 重なりを確認できない)
function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

export class World {
  readonly group = new THREE.Group()
  private readonly floorMaterial: THREE.ShaderMaterial
  private readonly shadow: THREE.Mesh
  private readonly keycaps: THREE.InstancedMesh
  private readonly keycapData: Keycap[] = []
  private readonly keycapMaterial: THREE.MeshStandardMaterial
  private readonly dummy = new THREE.Object3D()
  private readonly disposables: Array<{ dispose(): void }> = []

  constructor(avoidPath: THREE.Vector3[], avoidCameras: THREE.Vector3[]) {
    const floorGeometry = new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE)
    floorGeometry.rotateX(-Math.PI / 2)
    this.floorMaterial = new THREE.ShaderMaterial({
      vertexShader: floorVertex,
      fragmentShader: floorFragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uLine: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uFocus: { value: new THREE.Vector3() },
        uOpacity: { value: 1 },
        uTime: { value: 0 },
      },
    })
    const floor = new THREE.Mesh(floorGeometry, this.floorMaterial)
    floor.renderOrder = -2
    this.group.add(floor)

    const shadowTexture = createShadowTexture()
    const shadowGeometry = new THREE.PlaneGeometry(1.1, 1.1)
    shadowGeometry.rotateX(-Math.PI / 2)
    const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false })
    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial)
    this.shadow.position.y = 0.002
    this.shadow.renderOrder = -1
    this.group.add(this.shadow)

    const keycapGeometry = new RoundedBoxGeometry(0.18, 0.11, 0.18, 3, 0.035)
    this.keycapMaterial = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 })
    this.keycaps = new THREE.InstancedMesh(keycapGeometry, this.keycapMaterial, KEYCAP_COUNT)
    this.keycaps.frustumCulled = false

    const random = seededRandom(621)
    for (let i = 0; i < KEYCAP_COUNT; i++) {
      let base = new THREE.Vector3()
      // 立ち位置と歩く道筋のまわりは空けて、アバターに重ならないようにする
      // カメラの直前に来ると画面いっぱいのぼやけた塊になるため、カメラ位置のまわりも避ける
      for (let attempt = 0; attempt < 40; attempt++) {
        base = new THREE.Vector3((random() - 0.5) * 16, 0.3 + random() * 2.8, 3 - random() * 22)
        const clearOfPath = avoidPath.every((p) => Math.hypot(p.x - base.x, p.z - base.z) > 2.2)
        const clearOfCameras = avoidCameras.every((c) => c.distanceTo(base) > 2.2)
        if (clearOfPath && clearOfCameras) break
      }
      this.keycapData.push({
        base,
        phase: random() * Math.PI * 2,
        spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.6),
        scale: 0.6 + random() * 0.6,
      })
    }
    this.group.add(this.keycaps)

    this.disposables.push(floorGeometry, this.floorMaterial, shadowTexture, shadowGeometry, shadowMaterial, keycapGeometry, this.keycapMaterial)
  }

  setPalette(palette: WorldPalette) {
    const u = this.floorMaterial.uniforms
    ;(u.uLine.value as THREE.Color).copy(palette.accent)
    ;(u.uGlow.value as THREE.Color).copy(palette.accent2)
    u.uOpacity.value = palette.isDark ? 0.5 : 0.32

    // 3色をキーキャップのMod/Alpha/Accent風に割り当てる(自作キーボードのキーセット)
    const colors = [palette.accent, palette.accent2, palette.isDark ? new THREE.Color("#e8f1f0") : new THREE.Color("#ffffff")]
    for (let i = 0; i < KEYCAP_COUNT; i++) {
      this.keycaps.setColorAt(i, colors[i % 7 === 0 ? 1 : i % 3 === 0 ? 0 : 2])
    }
    if (this.keycaps.instanceColor) this.keycaps.instanceColor.needsUpdate = true
  }

  update(elapsed: number, avatarPosition: THREE.Vector3) {
    this.floorMaterial.uniforms.uTime.value = elapsed
    ;(this.floorMaterial.uniforms.uFocus.value as THREE.Vector3).copy(avatarPosition)
    this.shadow.position.x = avatarPosition.x
    this.shadow.position.z = avatarPosition.z

    for (let i = 0; i < KEYCAP_COUNT; i++) {
      const k = this.keycapData[i]
      this.dummy.position.copy(k.base)
      this.dummy.position.y += Math.sin(elapsed * 0.7 + k.phase) * 0.12
      this.dummy.rotation.set(k.spin.x * elapsed + k.phase, k.spin.y * elapsed, k.spin.z * elapsed)
      this.dummy.scale.setScalar(k.scale)
      this.dummy.updateMatrix()
      this.keycaps.setMatrixAt(i, this.dummy.matrix)
    }
    this.keycaps.instanceMatrix.needsUpdate = true
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
    this.keycaps.dispose()
  }
}
