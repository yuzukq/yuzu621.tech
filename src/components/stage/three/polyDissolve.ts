import * as THREE from "three"

export interface PolyDissolveOptions {
  /** root のローカル空間での掃引方向。この方向に進んだ面から先に崩れる */
  axis?: THREE.Vector3
  /** 破片が飛ぶ距離(m)。root のスケールに依らずワールド寸法で効く */
  spread?: number
}

// 面ごとの進行は start = key*SWEEP + rand*JITTER から DURATION 区間。
// 最後の面が p=1 ちょうどで終わるよう SWEEP+JITTER+DURATION=1 にしてある
const SWEEP = 0.5
const JITTER = 0.2
const DURATION = 0.3
const UP_BIAS = 0.55

const vertexCommon = /* glsl */ `
  #include <common>
  uniform float uDsProgress;
  uniform float uDsSpread;
  attribute vec3 aDsCenter;
  attribute vec3 aDsDir;
  attribute vec3 aDsBary;
  attribute vec3 aDsSeed;
  varying vec3 vDsBary;
  varying vec2 vDsState;
  bool dsActive = false;
  vec3 dsOffset = vec3(0.0);
  float dsScale = 1.0;
  mat3 dsRotation = mat3(1.0);

  // 位置と法線の両方が同じ状態を参照するため、beginnormal の時点で一度だけ解く
  void dsSolve() {
    vDsBary = aDsBary;
    vDsState = vec2(1.0, 0.0);
    float t = clamp((uDsProgress - (aDsSeed.y * ${SWEEP.toFixed(3)} + aDsSeed.x * ${JITTER.toFixed(3)})) / ${DURATION.toFixed(3)}, 0.0, 1.0);
    if (t <= 0.0) return;
    dsActive = true;
    float lineIn = smoothstep(0.0, 0.22, t);
    float lineOut = 1.0 - smoothstep(0.72, 1.0, t);
    float fill = 1.0 - smoothstep(0.18, 0.5, t);
    vDsState = vec2(fill, lineIn * lineOut);
    float x = clamp((t - 0.32) / 0.68, 0.0, 1.0);
    float move = 1.0 - (1.0 - x) * (1.0 - x);
    float r = aDsSeed.x;
    dsOffset = aDsDir * uDsSpread * move * (0.55 + 0.9 * fract(r * 7.31)) / (1.0 + aDsSeed.z / (uDsSpread + 0.02));
    dsScale = 1.0 - smoothstep(0.6, 1.0, t);
    vec3 a = normalize(vec3(sin(r * 91.7 + 1.3), cos(r * 47.3 + 0.4), sin(r * 13.1 + 2.2)));
    // 大きい面は回すと角が遠くまで振れて槍のように見えるので、面の大きさで回転量を抑える
    float ang = move * (r - 0.5) * 2.4 / (1.0 + aDsSeed.z / (0.12 * uDsSpread + 0.02));
    float c = cos(ang), s = sin(ang), k = 1.0 - c;
    dsRotation = mat3(
      k * a.x * a.x + c,       k * a.x * a.y + s * a.z, k * a.x * a.z - s * a.y,
      k * a.x * a.y - s * a.z, k * a.y * a.y + c,       k * a.y * a.z + s * a.x,
      k * a.x * a.z + s * a.y, k * a.y * a.z - s * a.x, k * a.z * a.z + c
    );
  }
`

const fragmentCommon = /* glsl */ `
  #include <common>
  uniform vec3 uDsEdge;
  uniform vec3 uDsGlow;
  varying vec3 vDsBary;
  varying vec2 vDsState;
`

// 輪郭は fwidth で画素幅に揃える。三角形が縮んでも線の太さが変わらない
const fragmentApply = /* glsl */ `
  float dsLine = 0.0;
  float dsHalo = 0.0;
  if (vDsState.y > 0.001) {
    float d = min(vDsBary.x, min(vDsBary.y, vDsBary.z));
    float w = max(fwidth(d), 1e-5);
    dsLine = 1.0 - smoothstep(w * 0.6, w * 1.6, d);
    dsHalo = (1.0 - smoothstep(0.0, w * 7.0, d)) * 0.35;
  }
  float dsEdge = clamp(dsLine + dsHalo, 0.0, 1.0) * vDsState.y;
  float dsFill = vDsState.x;
  #ifdef DS_BLEND
    diffuseColor.a *= dsFill;
    diffuseColor.a = max(diffuseColor.a, dsEdge);
  #else
    // 不透明のまま消すため画面ドアのディザで抜く。ブレンドにすると深度書き込みと
    // ソートの都合で、分解中だけ裏の面が手前に透ける
    float dsNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (max(dsFill, dsEdge) <= dsNoise) discard;
  #endif
  vec3 dsColor = mix(uDsGlow, uDsEdge, dsLine);
  outgoingLight = mix(outgoingLight, dsColor, dsEdge);
`

interface Uniforms {
  uDsProgress: THREE.IUniform<number>
  uDsSpread: THREE.IUniform<number>
  uDsEdge: THREE.IUniform<THREE.Color>
  uDsGlow: THREE.IUniform<THREE.Color>
}

interface Entry {
  mesh: THREE.Mesh
  originalGeometry: THREE.BufferGeometry
  originalMaterial: THREE.Material | THREE.Material[]
  shardGeometry: THREE.BufferGeometry
  shardMaterial: THREE.Material | THREE.Material[]
}

/**
 * 三角形ごとに破片へ分解して消す/集めて固める演出。
 * p=0 の間はメッシュの geometry/material を元のものへ戻しておくので、
 * 通常描画のコストは一切増えない。
 */
export class PolyDissolve {
  private readonly uniforms: Uniforms
  private readonly entries: Entry[] = []
  private readonly clonedMaterials = new Map<THREE.Material, THREE.Material>()
  private swapped = false
  private progress = 0
  private readonly spread: number

  constructor(root: THREE.Object3D, options: PolyDissolveOptions = {}) {
    this.spread = options.spread ?? 0.25
    this.uniforms = {
      uDsProgress: { value: 0 },
      uDsSpread: { value: this.spread },
      uDsEdge: { value: new THREE.Color() },
      uDsGlow: { value: new THREE.Color() },
    }
    const axis = (options.axis ?? new THREE.Vector3(1, 0, 0)).clone().normalize()

    root.updateWorldMatrix(true, true)
    const rootInverse = root.matrixWorld.clone().invert()
    const targets: Array<{ mesh: THREE.Mesh; toRoot: THREE.Matrix4 }> = []
    root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return
      if (!mesh.geometry.getAttribute("position")) return
      targets.push({ mesh, toRoot: rootInverse.clone().multiply(mesh.matrixWorld) })
    })

    const keys: Float32Array[] = []
    let min = Infinity
    let max = -Infinity
    const shardGeometries = targets.map(({ mesh, toRoot }) => {
      const built = this.buildShardGeometry(mesh.geometry, toRoot, axis)
      keys.push(built.keys)
      for (const k of built.keys) {
        if (k < min) min = k
        if (k > max) max = k
      }
      return built.geometry
    })

    const range = max - min > 1e-6 ? max - min : 1
    targets.forEach(({ mesh }, i) => {
      const geometry = shardGeometries[i]
      const seed = geometry.getAttribute("aDsSeed") as THREE.BufferAttribute
      const faceKeys = keys[i]
      for (let v = 0; v < seed.count; v++) seed.setY(v, (faceKeys[Math.floor(v / 3)] - min) / range)
      // 破片は元の外形の外へ飛ぶので、視錐台カリングが先に消さないよう半径を広げる
      geometry.computeBoundingSphere()
      if (geometry.boundingSphere) geometry.boundingSphere.radius += this.spread * 2.5
      this.entries.push({
        mesh,
        originalGeometry: mesh.geometry,
        originalMaterial: mesh.material,
        shardGeometry: geometry,
        shardMaterial: this.createShardMaterial(mesh.material),
      })
    })
  }

  setProgress(p: number): void {
    this.progress = Math.min(1, Math.max(0, p))
    this.uniforms.uDsProgress.value = this.progress
    this.swap(this.progress > 0)
  }

  setColors(edge: THREE.Color, glow: THREE.Color): void {
    this.uniforms.uDsEdge.value.copy(edge)
    this.uniforms.uDsGlow.value.copy(glow)
  }

  /** 初回の p>0 でシェーダコンパイルが走ってカクつくのを避けたいときに事前に呼ぶ */
  precompile(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): void {
    const was = this.swapped
    this.swap(true)
    renderer.compile(scene, camera)
    this.swap(was)
  }

  dispose(): void {
    this.swap(false)
    for (const entry of this.entries) entry.shardGeometry.dispose()
    for (const material of this.clonedMaterials.values()) material.dispose()
    this.entries.length = 0
    this.clonedMaterials.clear()
  }

  private swap(on: boolean): void {
    if (on === this.swapped) return
    this.swapped = on
    for (const entry of this.entries) {
      entry.mesh.geometry = on ? entry.shardGeometry : entry.originalGeometry
      entry.mesh.material = on ? entry.shardMaterial : entry.originalMaterial
    }
  }

  private buildShardGeometry(source: THREE.BufferGeometry, toRoot: THREE.Matrix4, axis: THREE.Vector3) {
    const geometry = source.index ? source.toNonIndexed() : source.clone()
    const count = geometry.getAttribute("position").count
    const faces = Math.floor(count / 3)
    const position = geometry.getAttribute("position")
    const center = new Float32Array(count * 3)
    const dir = new Float32Array(count * 3)
    const bary = new Float32Array(count * 3)
    const seed = new Float32Array(count * 3)
    const keys = new Float32Array(faces)

    const areaScale = Math.cbrt(Math.abs(toRoot.determinant()))
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(toRoot)
    const linear = new THREE.Matrix3().setFromMatrix4(toRoot)
    const inverseLinear = linear.clone().invert()
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    const centroid = new THREE.Vector3()
    const normal = new THREE.Vector3()
    const direction = new THREE.Vector3()
    const worldCentroid = new THREE.Vector3()
    const corners = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]

    for (let f = 0; f < faces; f++) {
      const i = f * 3
      a.fromBufferAttribute(position, i)
      b.fromBufferAttribute(position, i + 1)
      c.fromBufferAttribute(position, i + 2)
      centroid.copy(a).add(b).add(c).divideScalar(3)
      normal.copy(b).sub(a).cross(c.clone().sub(a))
      const area = 0.5 * normal.length() * areaScale * areaScale
      if (normal.lengthSq() < 1e-20) normal.set(0, 1, 0)
      normal.normalize()

      // 飛ぶ向きは root 空間で決め(面法線 + 上向き)、メッシュ局所へ戻して焼く。
      // こうするとメッシュ側にスケールや回転があっても「上」と飛距離が揃う
      direction.copy(normal).applyMatrix3(normalMatrix).normalize()
      direction.y += UP_BIAS
      direction.normalize().applyMatrix3(inverseLinear)

      const size = Math.sqrt(area)
      const rand = hash(f * 2654435761 + position.count)
      worldCentroid.copy(centroid).applyMatrix4(toRoot)
      keys[f] = worldCentroid.dot(axis)

      for (let k = 0; k < 3; k++) {
        const o = (i + k) * 3
        center[o] = centroid.x
        center[o + 1] = centroid.y
        center[o + 2] = centroid.z
        dir[o] = direction.x
        dir[o + 1] = direction.y
        dir[o + 2] = direction.z
        bary[o] = corners[k].x
        bary[o + 1] = corners[k].y
        bary[o + 2] = corners[k].z
        seed[(i + k) * 3] = rand
        seed[(i + k) * 3 + 2] = size
      }
    }

    geometry.setAttribute("aDsCenter", new THREE.BufferAttribute(center, 3))
    geometry.setAttribute("aDsDir", new THREE.BufferAttribute(dir, 3))
    geometry.setAttribute("aDsBary", new THREE.BufferAttribute(bary, 3))
    geometry.setAttribute("aDsSeed", new THREE.BufferAttribute(seed, 3))
    return { geometry, keys }
  }

  private createShardMaterial(source: THREE.Material | THREE.Material[]): THREE.Material | THREE.Material[] {
    if (Array.isArray(source)) return source.map((m) => this.cloneShardMaterial(m))
    return this.cloneShardMaterial(source)
  }

  private cloneShardMaterial(source: THREE.Material): THREE.Material {
    const cached = this.clonedMaterials.get(source)
    if (cached) return cached
    const material = source.clone()
    const blend = source.transparent
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", vertexCommon)
        .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n dsSolve();\n objectNormal = dsRotation * objectNormal;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n if (dsActive) transformed = aDsCenter + dsRotation * (position - aDsCenter) * dsScale + dsOffset;",
        )
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", fragmentCommon)
        .replace("#include <opaque_fragment>", `${fragmentApply}\n#include <opaque_fragment>`)
      if (blend) {
        shader.fragmentShader = `#define DS_BLEND\n${shader.fragmentShader}`
      }
    }
    material.customProgramCacheKey = () => `polyDissolve:${blend ? "blend" : "opaque"}`
    this.clonedMaterials.set(source, material)
    return material
  }
}

function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453
  return s - Math.floor(s)
}
