"""PCの中の世界(プロフィールの3D空間)の立体を作って world.glb に書き出す。

Blender 上で実行する(blender-mcp の execute、または
`blender --background --factory-startup --python assets/world/build_world.py -- <出力先>`)。
開いているシーンには触らず、作業用のシーンで作って書き出した後に消す。

座標: Blender は Z が上・-Y が奥。glTF(three.js)では Y が上・-Z が奥になる。
- pad   立ち位置の台座。中心が原点、天面が高さ 0。溝で区画の光の輪(半径 1.15 / 1.55)を受ける
- ring  通路の輪。中心が原点、半径 RING_RADIUS の円周に沿う。溝で通路の光の線(±0.62)を受ける
- frame ホログラムのウィンドウの枠。画面(幅 1、高さ 1/1.6)の外周に厚みを持たせる

頂点カラー(COLOR_0)の R は光る部分の印(溝の底・枠の発光線)。色そのものはシェーダで付ける。
"""

import math
import os
import sys

import bmesh
import bpy

FLOOR_DEPTH = 0.13  # 下の床の深さ(m)。World の RELIEF_DEPTH と合わせる
SEGMENTS = 96
RING_RADIUS = 6.5  # 立ち位置が並ぶ円の半径(m)。src/components/stage/three/ring.ts と合わせる
RING_SEGMENTS = 240

# 台座の断面(半径, 高さ, 光るか)。中心から外へ
PAD_PROFILE = [
    (0.0, 0.0, 0),
    (1.10, 0.0, 0),
    (1.10, -0.012, 1),
    (1.20, -0.012, 1),
    (1.20, 0.0, 0),
    (1.31, 0.0, 0),
    (1.35, -0.03, 0),
    (1.35, -0.045, 0),
    (1.52, -0.045, 0),
    (1.52, -0.056, 1),
    (1.58, -0.056, 1),
    (1.58, -0.045, 0),
    (1.72, -0.045, 0),
    (1.75, -0.065, 0),
    (1.75, -FLOOR_DEPTH, 0),
]

# 通路の断面(横位置, 高さ, 光るか)。左端から右端へ
_HALF = [
    (0.0, 0.0, 0),
    (0.59, 0.0, 0),
    (0.59, -0.012, 1),
    (0.65, -0.012, 1),
    (0.65, 0.0, 0),
    (0.75, 0.0, 0),
    (0.79, -0.035, 0),
    (0.79, -FLOOR_DEPTH, 0),
]
WALK_PROFILE = [(-x, z, g) for x, z, g in reversed(_HALF[1:])] + _HALF


def _paint(bm, glow_faces):
    layer = bm.loops.layers.color.new("Col")
    for face in bm.faces:
        value = 1.0 if face in glow_faces else 0.0
        for loop in face.loops:
            loop[layer] = (value, value, value, 1.0)


def build_pad():
    bm = bmesh.new()
    rings = []
    for r, z, _ in PAD_PROFILE:
        if r == 0.0:
            rings.append([bm.verts.new((0.0, 0.0, z))])
            continue
        rings.append(
            [
                bm.verts.new((r * math.cos(2 * math.pi * i / SEGMENTS), r * math.sin(2 * math.pi * i / SEGMENTS), z))
                for i in range(SEGMENTS)
            ]
        )
    glow = set()
    for k in range(1, len(rings)):
        inner, outer = rings[k - 1], rings[k]
        lit = PAD_PROFILE[k - 1][2] and PAD_PROFILE[k][2]
        for i in range(SEGMENTS):
            j = (i + 1) % SEGMENTS
            if len(inner) == 1:
                face = bm.faces.new((inner[0], outer[i], outer[j]))
            else:
                face = bm.faces.new((inner[i], outer[i], outer[j], inner[j]))
            if lit:
                glow.add(face)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    _paint(bm, glow)
    return bm


def build_ring():
    bm = bmesh.new()
    rows = []
    for i in range(RING_SEGMENTS):
        a = 2 * math.pi * i / RING_SEGMENTS
        rows.append(
            [bm.verts.new(((RING_RADIUS + x) * math.cos(a), (RING_RADIUS + x) * math.sin(a), z)) for x, z, _ in WALK_PROFILE]
        )
    glow = set()
    for i in range(RING_SEGMENTS):
        r0, r1 = rows[i], rows[(i + 1) % RING_SEGMENTS]
        for k in range(len(WALK_PROFILE) - 1):
            face = bm.faces.new((r0[k], r0[k + 1], r1[k + 1], r1[k]))
            if WALK_PROFILE[k][2] and WALK_PROFILE[k + 1][2]:
                glow.add(face)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # 断面が上に開いているため、法線は上(+Z)・外側を向くようにそろえる
    for face in bm.faces:
        if face.normal.z < -0.01:
            face.normal_flip()
    _paint(bm, glow)
    return bm


def _box(bm, x0, x1, z0, z1, y0, y1, glow, glow_front):
    """x: 横、z: 高さ、y: 奥行き(Blender の -Y が手前)"""
    result = bmesh.ops.create_cube(bm, size=1.0)
    verts = result["verts"]
    for v in verts:
        v.co.x = x0 if v.co.x < 0 else x1
        v.co.z = z0 if v.co.z < 0 else z1
        v.co.y = y0 if v.co.y < 0 else y1
    faces = {f for v in verts for f in v.link_faces}
    for face in faces:
        face.normal_update()
        if glow_front and face.normal.y < -0.5:
            glow.add(face)
    return faces


def build_frame():
    bm = bmesh.new()
    glow = set()
    w, h = 0.5, 0.5 / 1.6  # 画面の半分の幅・高さ
    bezel = 0.03
    back, front = 0.025, -0.012  # Blender の y。-y が手前

    # 外周の枠(上下左右の4本)
    _box(bm, -w - bezel, w + bezel, h, h + bezel, front, back, glow, False)
    _box(bm, -w - bezel, w + bezel, -h - bezel, -h, front, back, glow, False)
    _box(bm, -w - bezel, -w, -h, h, front, back, glow, False)
    _box(bm, w, w + bezel, -h, h, front, back, glow, False)
    # 枠の内側を縁取る細い発光線(画面との境目)
    lip = 0.006
    _box(bm, -w, w, h - lip, h, front - 0.004, front + 0.004, glow, True)
    _box(bm, -w, w, -h, -h + lip, front - 0.004, front + 0.004, glow, True)

    # 四隅の L 字の金具。枠より手前に出す
    leg, t = 0.12, 0.016
    z0, z1 = front - 0.03, front
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * (w + bezel), sz * (h + bezel)
            xa, xb = sorted((cx, cx - sx * leg))
            za, zb = sorted((cz, cz - sz * t))
            _box(bm, xa, xb, za, zb, z0, z1, glow, True)
            xa, xb = sorted((cx, cx - sx * t))
            za, zb = sorted((cz, cz - sz * leg))
            _box(bm, xa, xb, za, zb, z0, z1, glow, True)

    # 左上の見出しのタブ
    _box(bm, -w - bezel, -w + 0.3, h + bezel, h + bezel + 0.028, front + 0.004, back - 0.006, glow, False)
    _box(bm, -w + 0.02, -w + 0.22, h + bezel + 0.009, h + bezel + 0.019, front - 0.002, front + 0.004, glow, True)

    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    _paint(bm, glow)
    return bm


def main(out_path):
    previous = bpy.context.window.scene if bpy.context.window else bpy.context.scene
    scene = bpy.data.scenes.new("yuzu_world_build")
    if bpy.context.window:
        bpy.context.window.scene = scene
    made = []
    try:
        for name, build in (("pad", build_pad), ("ring", build_ring), ("frame", build_frame)):
            mesh = bpy.data.meshes.new(name)
            bm = build()
            bm.to_mesh(mesh)
            bm.free()
            mesh.color_attributes.active_color = mesh.color_attributes["Col"]
            # 円周方向はなめらかに、段の角は立てる
            mesh.shade_smooth()
            mesh.set_sharp_from_angle(angle=math.radians(35))
            obj = bpy.data.objects.new(name, mesh)
            scene.collection.objects.link(obj)
            made.append((obj, mesh))
        bpy.ops.object.select_all(action="DESELECT")
        for obj, _ in made:
            obj.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            use_active_scene=True,
            export_apply=True,
            export_normals=True,
            export_texcoords=False,
            export_materials="NONE",
            export_vertex_color="ACTIVE",
            export_yup=True,
        )
    finally:
        for obj, mesh in made:
            bpy.data.objects.remove(obj)
            bpy.data.meshes.remove(mesh)
        if bpy.context.window:
            bpy.context.window.scene = previous
        bpy.data.scenes.remove(scene)
    return {"out": out_path, "bytes": os.path.getsize(out_path)}


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    print(main(argv[0] if argv else os.path.join(os.getcwd(), "public/models/world.glb")))
