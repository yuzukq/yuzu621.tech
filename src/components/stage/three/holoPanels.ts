import * as THREE from "three"

/** パネルを並べる区画(立ち位置)。カメラの方を向けて、区画の奥に並べる */
export interface HoloDistrict {
  position: THREE.Vector3
  cameraYaw: number
}

const ATLAS_COLS = 4
const ATLAS_ROWS = 2
const CELL_ASPECT = 1.6
// 区画が起動してから、パネルが開ききるまで
const OPEN_SEC = 0.5
// 開く直前の明滅(電源が入る瞬間の不安定さ)
const FLICKER_SEC = 0.55
// 手前のテキストの邪魔にならない明るさ
const PANEL_OPACITY = 0.42

const vertexShader = /* glsl */ `
  attribute vec4 aInfo; // 区画, 乱数, 図柄, 遅れ(秒)
  uniform float uBoot[5];
  uniform float uNear[5];
  uniform float uBorn;
  uniform float uTime;
  varying vec2 vUv;
  varying float vLocalY;
  varying float vPower;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  void main() {
    int district = int(aInfo.x + 0.5);
    float boot = uBoot[district];
    float age = uTime - max(boot, uBorn) - aInfo.w;
    float open = clamp(age / ${OPEN_SEC.toFixed(2)}, 0.0, 1.0);
    open = 1.0 - pow(1.0 - open, 3.0);

    // 開く時は横一本の線から縦に広がる
    vec3 p = position;
    p.y *= max(open, 0.015);
    vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
    world.y += sin(uTime * 0.55 + aInfo.y * 6.283) * 0.035;
    gl_Position = projectionMatrix * viewMatrix * world;

    float flicker = age < ${FLICKER_SEC.toFixed(2)} ? step(0.45, hash(floor(uTime * 22.0) + aInfo.y * 97.0)) : 1.0;
    // 開いた直後は明るく灯り、すぐに落ち着く
    vPower = age < 0.0 ? 0.0 : flicker * mix(0.55, 1.0, open) * (1.0 + 1.6 * exp(-max(age - ${OPEN_SEC.toFixed(2)}, 0.0) * 3.0));
    vPower *= exp(-distance(world.xyz, cameraPosition) * 0.06) * uNear[district];

    float cell = aInfo.z;
    float col = mod(cell, ${ATLAS_COLS}.0);
    float row = ${ATLAS_ROWS - 1}.0 - floor(cell / ${ATLAS_COLS}.0);
    vUv = (uv + vec2(col, row)) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
    vLocalY = uv.y;
  }
`

const fragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying float vLocalY;
  varying float vPower;

  void main() {
    if (vPower <= 0.001) discard;
    float a = texture2D(uAtlas, vUv).a;
    // ゆっくり下りる走査線で、表示が生きている感じを出す
    float scan = 0.82 + 0.18 * smoothstep(0.0, 0.08, abs(fract(vLocalY - uTime * 0.18) - 0.5));
    gl_FragColor = vec4(uColor, a * scan * vPower * uOpacity);
    #include <colorspace_fragment>
  }
`

/**
 * 区画の奥に浮かぶホログラムのパネル群。全部で1回の描画にまとめ、区画ごとの起動(開く・明滅)は
 * World と共有する起動時刻の uniform からシェーダで計算する
 */
export class HoloPanels {
  readonly mesh: THREE.InstancedMesh
  readonly material: THREE.ShaderMaterial
  private readonly texture: THREE.CanvasTexture
  private readonly geometry: THREE.PlaneGeometry

  constructor(options: {
    districts: HoloDistrict[]
    perDistrict: number
    boot: { value: number[] }
    near: { value: number[] }
    time: { value: number }
    born: number
    avoid: (p: THREE.Vector3) => boolean
    small: boolean
  }) {
    const { districts, perDistrict } = options
    this.texture = createAtlas(options.small ? 128 : 256)
    this.geometry = new THREE.PlaneGeometry(1, 1 / CELL_ASPECT)
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uAtlas: { value: this.texture },
        uColor: { value: new THREE.Color() },
        uOpacity: { value: PANEL_OPACITY },
        uBoot: options.boot,
        uNear: options.near,
        uTime: options.time,
        uBorn: { value: options.born },
      },
    })

    const count = districts.length * perDistrict
    const info = new Float32Array(count * 4)
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, count)
    // インスタンスは区画をまたいで広く散るので、まとめた境界球では判定しない
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1

    const random = seededRandom(1621)
    const dummy = new THREE.Object3D()
    let index = 0
    districts.forEach((district, d) => {
      const forward = new THREE.Vector3(Math.sin(district.cameraYaw), 0, Math.cos(district.cameraYaw))
      const right = new THREE.Vector3(forward.z, 0, -forward.x)
      for (let i = 0; i < perDistrict; i++) {
        const width = 0.9 + random() * 1.2
        const position = new THREE.Vector3()
        for (let attempt = 0; attempt < 30; attempt++) {
          position
            .copy(district.position)
            .addScaledVector(forward, -(4.5 + random() * 6))
            .addScaledVector(right, (random() - 0.5) * 14)
          position.y = 0.5 + random() * 3.2 + width / CELL_ASPECT / 2
          if (!options.avoid(position)) break
        }
        dummy.position.copy(position)
        dummy.rotation.set(0, district.cameraYaw + (random() - 0.5) * 0.7, 0)
        dummy.scale.setScalar(width)
        dummy.updateMatrix()
        this.mesh.setMatrixAt(index, dummy.matrix)
        const distance = position.distanceTo(district.position)
        info.set(
          [d, random(), Math.floor(random() * ATLAS_COLS * ATLAS_ROWS), 0.2 + distance * 0.09 + random() * 0.35],
          index * 4,
        )
        index++
      }
    })
    this.geometry.setAttribute("aInfo", new THREE.InstancedBufferAttribute(info, 4))
  }

  setColor(color: THREE.Color) {
    ;(this.material.uniforms.uColor.value as THREE.Color).copy(color)
  }

  dispose() {
    this.texture.dispose()
    this.geometry.dispose()
    this.material.dispose()
    this.mesh.dispose()
  }
}

// 毎回同じ配置・同じ図柄にする(リロードのたびに背景が変わると、立ち位置との重なりを確認できない)
function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/** 計器やグラフのような図柄を描いた白いアトラス。色はシェーダで付ける */
function createAtlas(cellWidth: number): THREE.CanvasTexture {
  const cellHeight = Math.round(cellWidth / CELL_ASPECT)
  const canvas = document.createElement("canvas")
  canvas.width = cellWidth * ATLAS_COLS
  canvas.height = cellHeight * ATLAS_ROWS
  const ctx = canvas.getContext("2d")!
  const random = seededRandom(77)
  const drawers = [drawBars, drawSliders, drawCalendar, drawWave, drawMatrix, drawLines, drawGauge, drawProgress]
  for (let cell = 0; cell < ATLAS_COLS * ATLAS_ROWS; cell++) {
    const x = (cell % ATLAS_COLS) * cellWidth
    const y = Math.floor(cell / ATLAS_COLS) * cellHeight
    ctx.save()
    ctx.translate(x, y)
    drawFrame(ctx, cellWidth, cellHeight)
    const pad = cellWidth * 0.07
    ctx.translate(pad, pad + cellHeight * 0.1)
    drawers[cell](ctx, cellWidth - pad * 2, cellHeight - pad * 2 - cellHeight * 0.1, random)
    ctx.restore()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

type Drawer = (ctx: CanvasRenderingContext2D, w: number, h: number, random: () => number) => void

function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const inset = w * 0.015
  ctx.fillStyle = "rgba(255,255,255,0.05)"
  ctx.fillRect(inset, inset, w - inset * 2, h - inset * 2)
  ctx.strokeStyle = "rgba(255,255,255,0.95)"
  ctx.lineWidth = Math.max(1.5, w * 0.012)
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
  // 見出しの帯
  ctx.fillStyle = "rgba(255,255,255,0.55)"
  ctx.fillRect(inset, inset, w - inset * 2, h * 0.08)
}

const drawBars: Drawer = (ctx, w, h, random) => {
  const n = 9
  const gap = w / n
  ctx.fillStyle = "rgba(255,255,255,0.85)"
  for (let i = 0; i < n; i++) {
    const bh = h * (0.2 + random() * 0.75)
    ctx.fillRect(i * gap + gap * 0.2, h - bh, gap * 0.6, bh)
  }
}

const drawSliders: Drawer = (ctx, w, h, random) => {
  const n = 7
  ctx.strokeStyle = "rgba(255,255,255,0.6)"
  ctx.fillStyle = "rgba(255,255,255,0.95)"
  ctx.lineWidth = Math.max(1, w * 0.006)
  for (let i = 0; i < n; i++) {
    const x = (w / n) * (i + 0.5)
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
    ctx.fillRect(x - w * 0.025, h * (0.1 + random() * 0.75), w * 0.05, h * 0.07)
  }
}

const drawCalendar: Drawer = (ctx, w, h, random) => {
  const cols = 7
  const rows = 5
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = `rgba(255,255,255,${random() < 0.2 ? 0.9 : 0.35})`
      ctx.fillRect((w / cols) * c + 2, (h / rows) * r + 2, w / cols - 4, h / rows - 4)
    }
  }
}

const drawWave: Drawer = (ctx, w, h, random) => {
  ctx.strokeStyle = "rgba(255,255,255,0.95)"
  ctx.lineWidth = Math.max(1.5, w * 0.01)
  ctx.beginPath()
  const phase = random() * 6
  for (let i = 0; i <= 60; i++) {
    const x = (w * i) / 60
    const y = h * 0.35 + Math.sin(i * 0.45 + phase) * h * 0.18 * (0.6 + 0.4 * Math.sin(i * 0.13))
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  ctx.fillStyle = "rgba(255,255,255,0.5)"
  for (let i = 0; i < 3; i++) ctx.fillRect(0, h * (0.72 + i * 0.1), w * (0.4 + random() * 0.5), h * 0.04)
}

const drawMatrix: Drawer = (ctx, w, h, random) => {
  const cols = 14
  const rows = 7
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (random() < 0.45) continue
      ctx.fillStyle = `rgba(255,255,255,${0.3 + random() * 0.7})`
      ctx.beginPath()
      ctx.arc((w / cols) * (c + 0.5), (h / rows) * (r + 0.5), Math.min(w / cols, h / rows) * 0.28, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

const drawLines: Drawer = (ctx, w, h, random) => {
  const n = 7
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(255,255,255,${i === 0 ? 0.9 : 0.5})`
    const indent = random() < 0.4 ? w * 0.08 : 0
    ctx.fillRect(indent, (h / n) * i, (w - indent) * (0.35 + random() * 0.6), h / n / 2.6)
  }
}

const drawGauge: Drawer = (ctx, w, h, random) => {
  const r = Math.min(w * 0.22, h * 0.45)
  ctx.lineWidth = Math.max(2, r * 0.14)
  for (let i = 0; i < 2; i++) {
    const cx = w * (0.25 + i * 0.5)
    const cy = h * 0.5
    ctx.strokeStyle = "rgba(255,255,255,0.3)"
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = "rgba(255,255,255,0.95)"
    ctx.beginPath()
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (0.3 + random() * 0.6))
    ctx.stroke()
  }
}

const drawProgress: Drawer = (ctx, w, h, random) => {
  const n = 5
  for (let i = 0; i < n; i++) {
    const y = (h / n) * i + h / n / 4
    ctx.fillStyle = "rgba(255,255,255,0.25)"
    ctx.fillRect(w * 0.3, y, w * 0.7, h / n / 2.4)
    ctx.fillStyle = "rgba(255,255,255,0.9)"
    ctx.fillRect(w * 0.3, y, w * 0.7 * (0.15 + random() * 0.85), h / n / 2.4)
    ctx.fillRect(0, y, w * 0.22, h / n / 2.4)
  }
}
