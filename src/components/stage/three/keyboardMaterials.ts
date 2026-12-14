import * as THREE from "three"

// 実機のケースはラメ入りの透明な樹脂。粒は 1mm 角ほどの格子に散らし、粒ごとに向きを変えた
// 小さな鏡として、視線に正対した粒だけを瞬かせる
const GLITTER_CELL = 0.0009 // m
const GLITTER_DENSITY = 0.3
const GLITTER_GAIN = 4.0
// 粒の傾きのばらつき。大きいほど、正対して光る粒が少なく、角度を変えた時に入れ替わる
const GLITTER_SCATTER = 1.5
const CASE_OPACITY = 0.58
// ケースの高さ。LEDの光は上(スイッチの側)ほど強く透ける
const CASE_HEIGHT = 0.016 // m
const CAP_HEIGHT = 0.0083 // m

/** ラメ入りの透明なケース。色は GLB のケースの色を使う */
export function createCaseMaterial(source: THREE.MeshStandardMaterial, glint: THREE.Color): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    name: source.name,
    color: source.color,
    roughness: 0.28,
    metalness: 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: CASE_OPACITY,
    depthWrite: false,
    side: source.side,
    emissive: new THREE.Color(0, 0, 0),
  })
  const uniforms = { uGlintTint: { value: glint } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCasePos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCasePos = position;")
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vCasePos;
        uniform vec3 uGlintTint;
        vec3 caseHash(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= 0.3 + 0.7 * smoothstep(0.0, ${CASE_HEIGHT.toFixed(4)}, vCasePos.y);`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `{
          vec3 cell = floor(vCasePos / ${GLITTER_CELL.toFixed(5)});
          vec3 h = caseHash(cell);
          float flake = step(${(1 - GLITTER_DENSITY).toFixed(2)}, h.x);
          vec3 flakeNormal = normalize(normal + (caseHash(cell + 17.0) - 0.5) * ${GLITTER_SCATTER.toFixed(2)});
          float glint = flake * pow(max(dot(flakeNormal, normalize(vViewPosition)), 0.0), 24.0);
          // 粒が1画素より小さく映る時は、瞬かせるとちらつくだけなので、粒の分だけ明るくする
          float resolved = 1.0 - smoothstep(0.7, 1.8, length(fwidth(vCasePos)) / ${GLITTER_CELL.toFixed(5)});
          vec3 tint = mix(vec3(1.0), uGlintTint, h.y);
          outgoingLight += tint * (glint * ${GLITTER_GAIN.toFixed(1)} * resolved + flake * 0.05 * (1.0 - resolved));
          diffuseColor.a = max(diffuseColor.a, glint * resolved);
        }
        #include <opaque_fragment>`,
      )
  }
  material.customProgramCacheKey = () => "kbCase"
  return material
}

/** 透過キャップは下から照らされるので、LEDの光を裾ほど強く透かす */
export function glowFromSkirt(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vCapHeight;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCapHeight = position.y;")
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vCapHeight;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= mix(1.6, 0.2, smoothstep(0.0, ${CAP_HEIGHT.toFixed(4)}, vCapHeight));`,
      )
  }
  material.customProgramCacheKey = () => "kbCap"
}
