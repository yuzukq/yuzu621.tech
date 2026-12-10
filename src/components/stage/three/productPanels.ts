import * as THREE from "three"

const PANEL_WIDTH = 0.62
const PANEL_HEIGHT = PANEL_WIDTH * (9 / 16)
// 実寸のまま棚に置くと、手前のテキストやカードの枠と競合する
const SHELF_SCALE = 0.6
const FLY_SEC = 0.9

export type PanelState = "shelf" | "held" | "docked"

interface Panel {
  mesh: THREE.Mesh
  frame: THREE.Mesh
  state: PanelState
  /** 状態遷移の補間(0→1)。遷移元の姿勢を from に保持する */
  t: number
  fromPos: THREE.Vector3
  fromQuat: THREE.Quaternion
  fromScale: THREE.Vector3
  shelfPos: THREE.Vector3
  shelfQuat: THREE.Quaternion
  phase: number
}

export interface PanelTargets {
  /** 手で持っている時の位置と向き */
  heldPos: THREE.Vector3
  heldQuat: THREE.Quaternion
  /** DOMの枠に重ねる時の位置・向き・大きさ(m) */
  dockPos: THREE.Vector3
  dockQuat: THREE.Quaternion
  dockSize: THREE.Vector2
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

export class ProductPanels {
  readonly group = new THREE.Group()
  private readonly panels: Panel[] = []
  private readonly geometry = new THREE.PlaneGeometry(1, 1)
  private readonly frameMaterial = new THREE.MeshBasicMaterial({ color: 0x39c5bb, transparent: true, opacity: 0.9 })
  private readonly textures: THREE.Texture[] = []
  private readonly materials: THREE.Material[] = []
  private readonly tmpPos = new THREE.Vector3()
  private readonly tmpQuat = new THREE.Quaternion()
  private readonly tmpScale = new THREE.Vector3()

  constructor(thumbnails: string[], shelfCenter: THREE.Vector3, shelfFacing: number) {
    const loader = new THREE.TextureLoader()
    const count = thumbnails.length
    const facing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), shelfFacing)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(facing)

    thumbnails.forEach((url, i) => {
      const texture = loader.load(url)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      this.textures.push(texture)
      const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false })
      this.materials.push(material)
      const mesh = new THREE.Mesh(this.geometry, material)
      const frame = new THREE.Mesh(this.geometry, this.frameMaterial)
      frame.position.z = -0.004
      frame.scale.set(1.04, 1.06, 1)
      mesh.add(frame)
      mesh.frustumCulled = false

      const u = count > 1 ? i / (count - 1) - 0.5 : 0
      const shelfPos = shelfCenter
        .clone()
        .addScaledVector(right, u * 1.8)
        .add(new THREE.Vector3(0, 0.95 + (i % 2) * 0.35, Math.abs(u) * 0.6))
      mesh.position.copy(shelfPos)
      mesh.quaternion.copy(facing)
      mesh.scale.set(PANEL_WIDTH * SHELF_SCALE, PANEL_HEIGHT * SHELF_SCALE, 1)
      this.group.add(mesh)
      this.panels.push({
        mesh,
        frame,
        state: "shelf",
        t: 1,
        fromPos: shelfPos.clone(),
        fromQuat: facing.clone(),
        fromScale: mesh.scale.clone(),
        shelfPos,
        shelfQuat: facing.clone(),
        phase: i * 1.3,
      })
    })
  }

  get count() {
    return this.panels.length
  }

  shelfPosition(index: number, target: THREE.Vector3) {
    return target.copy(this.panels[index]?.shelfPos ?? target)
  }

  stateOf(index: number): PanelState | null {
    return this.panels[index]?.state ?? null
  }

  /** 遷移を始める。補間は現在の見た目の姿勢から始めるので、途中で切り替えても飛ばない */
  setState(index: number, state: PanelState) {
    const panel = this.panels[index]
    if (!panel || panel.state === state) return
    panel.fromPos.copy(panel.mesh.position)
    panel.fromQuat.copy(panel.mesh.quaternion)
    panel.fromScale.copy(panel.mesh.scale)
    panel.state = state
    panel.t = 0
  }

  /** 棚以外にあるパネルをすべて棚へ戻す */
  returnAll(except = -1) {
    this.panels.forEach((_, i) => {
      if (i !== except) this.setState(i, "shelf")
    })
  }

  setAccent(color: THREE.Color) {
    this.frameMaterial.color.copy(color)
  }

  update(delta: number, elapsed: number, targets: PanelTargets) {
    for (const panel of this.panels) {
      panel.t = Math.min(panel.t + delta / FLY_SEC, 1)
      const { mesh } = panel

      if (panel.state === "shelf") {
        this.tmpPos.copy(panel.shelfPos)
        this.tmpPos.y += Math.sin(elapsed * 0.9 + panel.phase) * 0.04
        this.tmpQuat.copy(panel.shelfQuat)
        this.tmpScale.set(PANEL_WIDTH * SHELF_SCALE, PANEL_HEIGHT * SHELF_SCALE, 1)
      } else if (panel.state === "held") {
        this.tmpPos.copy(targets.heldPos)
        this.tmpQuat.copy(targets.heldQuat)
        this.tmpScale.set(PANEL_WIDTH * 0.8, PANEL_HEIGHT * 0.8, 1)
      } else {
        this.tmpPos.copy(targets.dockPos)
        this.tmpQuat.copy(targets.dockQuat)
        this.tmpScale.set(targets.dockSize.x, targets.dockSize.y, 1)
      }

      const k = easeInOut(panel.t)
      mesh.position.lerpVectors(panel.fromPos, this.tmpPos, k)
      // 飛んでいる間は弧を描かせる(直線だと「移動した」ではなく「ずれた」に見える)
      mesh.position.y += Math.sin(Math.PI * k) * (panel.t < 1 ? 0.45 : 0)
      mesh.quaternion.slerpQuaternions(panel.fromQuat, this.tmpQuat, k)
      mesh.scale.lerpVectors(panel.fromScale, this.tmpScale, k)
      panel.frame.visible = panel.state !== "docked" || panel.t < 1
    }
  }

  dispose() {
    this.geometry.dispose()
    this.frameMaterial.dispose()
    for (const t of this.textures) t.dispose()
    for (const m of this.materials) m.dispose()
  }
}
