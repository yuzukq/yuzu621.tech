"""自作キーボード(Corne V4)の STL から keyboard.glb を組み立てる Blender スクリプト。

実行: Blender -b --factory-startup -P assets/keyboard/build_keyboard.py
環境変数: KB_STL_DIR(STL の置き場), KB_OUT_DIR(raw.glb と .blend の出力先)
座標: Fusion の mm・Z-up を、中心(x=152.95,y=51.3,z=0)基準の m に変換する。
Blender の Z-up のまま置けば glTF エクスポータが Y-up(奥行き = -Z)にしてくれる。
"""
import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.environ.get("KB_STL_DIR", os.path.join(HERE, "stl"))
OUT_DIR = os.environ.get("KB_OUT_DIR", HERE)
RAW_GLB = os.path.join(OUT_DIR, "raw.glb")
BLEND = os.path.join(HERE, "keyboard.blend")

CX, CY = 152.95, 51.3
HALF_CX = {"L": 71.475, "R": 234.425}
MM = 0.001
FPS = 60
CLIP_END = 8.0

# 左右半分に共通の列・行・キャップ色。右は鏡像で同じ index を使う。
KEYMAP = {
    4: ("c0", 0, ("", ""), "red"), 20: ("c0", 1, ("", ""), "white"), 7: ("c0", 2, ("", "]}"), "white"),
    3: ("c1", 0, ("Q", "P"), "white"), 16: ("c1", 1, ("A", "'\""), "white"), 21: ("c1", 2, ("Z", "[{"), "white"),
    10: ("c2", 0, ("W", "O"), "white"), 9: ("c2", 1, ("S", "L"), "white"), 19: ("c2", 2, ("X", ".>"), "white"),
    8: ("c3", 0, ("E", "I"), "white"), 14: ("c3", 1, ("D", "K"), "white"), 5: ("c3", 2, ("C", ",<"), "white"),
    13: ("c4", 0, ("R", "U"), "white"), 1: ("c4", 1, ("F", "J"), "white"), 18: ("c4", 2, ("V", "M"), "white"),
    6: ("c5", 0, ("T", "Y"), "white"), 23: ("c5", 1, ("G", "H"), "white"), 22: ("c5", 2, ("B", "N"), "white"),
    17: ("c6", 0, ("Alt", "=+"), "black/white"), 12: ("c6", 1, ("Ctrl", "-_"), "black/white"),
    11: ("t0", 0, ("←", "↑"), "red"), 15: ("t1", 0, ("→", "↓"), "red"),
    2: ("t2", 0, ("Ctrl", "Ctrl"), "black"),
}


def srgb(hex_str):
    h = hex_str.lstrip("#")
    return tuple(
        (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
        for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    ) + (1.0,)


def make_material(name, color, rough=0.5, metal=0.0, alpha=1.0, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = srgb(emit)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        m.surface_render_method = "BLENDED"
    return m


def build_materials():
    return {
        "kb_shell": make_material("kb_shell", "#2fd0b6", 0.35, alpha=0.8),
        "kb_base": make_material("kb_base", "#eef0ee", 0.55),
        "kb_plate": make_material("kb_plate", "#dff0f5", 0.6, alpha=0.4),
        "kb_black": make_material("kb_black", "#141416", 0.55),
        "kb_red": make_material("kb_red", "#d4151f", 0.5),
        "kb_steel": make_material("kb_steel", "#a8acb2", 0.35, metal=1.0),
        "kb_pcb": make_material("kb_pcb", "#0e4a2c", 0.45),
        "kb_switch": make_material("kb_switch", "#e8eef4", 0.3, alpha=0.8),
        "kb_led": make_material("kb_led", "#3b7bff", 0.3, emit="#3b7bff", emit_strength=8.0),
        "kb_cap_white": make_material("kb_cap_white", "#f1f0ea", 0.42),
        "kb_cap_red": make_material("kb_cap_red", "#d0111b", 0.4),
        "kb_cap_black": make_material("kb_cap_black", "#16161a", 0.4),
    }


# ---------- メッシュ読み込み・変換 ----------

def load_stl(name):
    before = set(bpy.data.objects)
    bpy.ops.wm.stl_import(filepath=os.path.join(STL_DIR, name + ".stl"))
    obj = next(o for o in bpy.data.objects if o not in before)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bpy.data.objects.remove(obj)
    # STL は三角形ごとに頂点が重複していて、そのままだと法線が面ごとに割れて重い
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    return bm


def to_half_local(bm, side, mirror):
    cx = HALF_CX[side]
    for v in bm.verts:
        x = 2 * CX - v.co.x if mirror else v.co.x
        v.co = Vector(((x - cx) * MM, (v.co.y - CY) * MM, v.co.z * MM))
    if mirror:
        # 鏡像は巻き方向が逆になるので、反転しないと裏面が表になる
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def bm_to_mesh(name, parts, materials):
    """parts: [(bmesh, material名)]。スロット順は parts の並び。"""
    me = bpy.data.meshes.new(name)
    combined = bmesh.new()
    slots = []
    for bm, mat in parts:
        if mat not in slots:
            slots.append(mat)
        start = len(combined.faces)
        tmp = bpy.data.meshes.new("tmp")
        bm.to_mesh(tmp)
        combined.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
        combined.faces.ensure_lookup_table()
        for f in combined.faces[start:]:
            f.material_index = slots.index(mat)
    combined.to_mesh(me)
    combined.free()
    for s in slots:
        me.materials.append(materials[s])
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(35))
    return me


def new_object(name, me, parent=None, loc=(0, 0, 0), yaw=0.0):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = loc
    o.rotation_euler = (0, 0, yaw)
    return o


# ---------- スイッチ・キーキャップのモデリング ----------

def frustum(bm, z0, z1, h0, h1, top=True, bottom=False):
    def ring(z, h):
        return [bm.verts.new(Vector((sx * h, sy * h, z))) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    a, b = ring(z0, h0), ring(z1, h1)
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((a[i], a[j], b[j], b[i]))
    if top:
        bm.faces.new(b)
    if bottom:
        bm.faces.new(a[::-1])


def build_switch(materials):
    # 原点はスイッチ下面中心。Fusion のプレースホルダ(z 7.1..18.7)に合わせ、
    # ステム先端をキーキャップ底面(+12.5mm)に接触させる
    body = bmesh.new()
    frustum(body, 0, 5.0, 6.95, 6.95, top=False)
    frustum(body, 5.0, 5.8, 7.6, 7.6)
    frustum(body, 5.8, 9.0, 6.8, 6.0)
    stem = bmesh.ops.create_cone(body, cap_ends=True, segments=8, radius1=2.7, radius2=2.7, depth=3.5)
    bmesh.ops.translate(body, verts=stem["verts"], vec=(0, 0, 10.75))
    led = bmesh.new()
    # LED 窓は前面(-Y)に出す。キーキャップの下の隙間から青く見せるため
    lens = bmesh.ops.create_cube(led, size=1.0)
    for v in lens["verts"]:
        v.co = Vector((v.co.x * 4.0, -6.4 + v.co.y * 0.9, 7.15 + v.co.z * 1.7))
    for bm in (body, led):
        for v in bm.verts:
            v.co *= MM
    return bm_to_mesh("kb_switch_mesh", [(body, "kb_switch"), (led, "kb_led")], materials)


def rounded_ring(hx, hy, r, seg=3):
    pts = []
    corners = [(hx - r, hy - r, 0), (-(hx - r), hy - r, 90), (-(hx - r), -(hy - r), 180), (hx - r, -(hy - r), 270)]
    for idx, (cx, cy, a0) in enumerate(corners):
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        # 辺の中央に頂点を足さないと、皿の曲面が前後の縁で直線補間になって浅く見える
        if idx == 0:
            pts.append((0.0, hy))
        if idx == 2:
            pts.append((0.0, -hy))
    return pts


def build_keycap(name, width, depth, cap_mat, materials):
    """原点は底面中心。上面(皿)の UV を 0..1、それ以外を (0.03,0.03) に置く。"""
    H = 8.0
    hx0, hy0 = width / 2, depth / 2
    hxt, hyt = hx0 - 2.75, hy0 - 2.2
    tilt, dish = 0.35, 0.65

    def lerp_half(f):
        return hx0 + (hxt - hx0) * f, hy0 + (hyt - hy0) * f

    spec = [
        (0.0, hx0, hy0, 1.6), (0.5, *lerp_half(0.5), 1.6), (0.86, *lerp_half(0.86), 1.5),
        (0.97, hxt + 0.4, hyt + 0.4, 1.4), (1.0, hxt, hyt, 1.3),
    ]

    def zfun(x, y, fz):
        z = H * fz + tilt * (y / hyt) * fz
        if fz >= 1.0:
            z -= dish * max(0.0, 1 - (x / hxt) ** 2)
        return z

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rings = []
    for fz, hx, hy, r in spec:
        rings.append([bm.verts.new(Vector((x, y, zfun(x, y, fz)))) for x, y in rounded_ring(hx, hy, r)])
    top0 = rounded_ring(hxt, hyt, 1.3)
    for s in (0.66, 0.33):
        rings.append([bm.verts.new(Vector((x * s, y * s, zfun(x * s, y * s, 1.0)))) for x, y in top0])
    centre = bm.verts.new(Vector((0, 0, zfun(0, 0, 1.0))))
    base_c = bm.verts.new(Vector((0, 0, 0)))

    n = len(rings[0])
    side_faces, top_faces = [], []
    for a in range(len(rings) - 1):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((rings[a][i], rings[a][j], rings[a + 1][j], rings[a + 1][i]))
            (top_faces if a >= 4 else side_faces).append(f)
    for i in range(n):
        top_faces.append(bm.faces.new((rings[-1][(i + 1) % n], rings[-1][i], centre)))
        side_faces.append(bm.faces.new((base_c, rings[0][(i + 1) % n], rings[0][i])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    for f in top_faces:
        for l in f.loops:
            l[uv].uv = (min(1, max(0, (l.vert.co.x + hxt) / (2 * hxt))), min(1, max(0, (l.vert.co.y + hyt) / (2 * hyt))))
    for f in side_faces:
        for l in f.loops:
            l[uv].uv = (0.03, 0.03)
    for v in bm.verts:
        v.co *= MM
    me = bm_to_mesh(name, [(bm, cap_mat)], materials)
    return me


# ---------- プレースホルダからの位置・向き抽出 ----------

def placeholder_pose(bm):
    """戻り値: 底面中心, 底面 z, yaw, ローカル X 方向の辺長, ローカル Y 方向の辺長。"""
    zmin = min(v.co.z for v in bm.verts)
    bottom = [v.co.copy() for v in bm.verts if abs(v.co.z - zmin) < 1e-3]
    c = sum(bottom, Vector()) / len(bottom)
    bottom.sort(key=lambda p: math.atan2(p.y - c.y, p.x - c.x))
    e0, e1 = bottom[1] - bottom[0], bottom[2] - bottom[1]
    # 1.5u の親指キーは縦置きなので、長辺ではなく「X 軸に近い辺」をローカル X とする
    ex, ey = sorted((e0, e1), key=lambda e: abs(math.sin(math.atan2(e.y, e.x))))
    yaw = math.atan2(ex.y, ex.x)
    if yaw > math.pi / 2:
        yaw -= math.pi
    elif yaw < -math.pi / 2:
        yaw += math.pi
    return c, zmin, yaw, ex.length, ey.length


# ---------- アニメーション ----------

REST = {}


def ease_out(t):
    return 1 - (1 - t) ** 3


def animate(obj, rest, t0, dur, off, dip=0.0, tail=0.0, pop=False, steps=8):
    """rest の位置へ off だけ離れた所から ease-out で入る。seat = t0+dur(最も沈む瞬間)。"""
    rest = Vector(rest)
    off = Vector(off)
    dipv = Vector((0, 0, -dip))
    keys = [(0.0, off)]
    if t0 > 1e-6:
        keys.append((t0, off))
    for j in range(1, steps + 1):
        tau = j / steps
        p = ease_out(tau)
        keys.append((t0 + tau * dur, off * (1 - p) + dipv * p))
    if tail > 0:
        keys.append((t0 + dur + tail, Vector((0, 0, 0))))
    for t, o in keys:
        obj.location = rest + o
        obj.keyframe_insert("location", frame=t * FPS)
    if pop:
        # 0 スケールで隠しておくのは、start 前に空中へ全部のキーが浮いて見えるのを避けるため
        for t, s in ((0.0, 0.001), (t0, 0.001), (t0 + dur * 0.35, 1.0)):
            obj.scale = (s, s, s)
            obj.keyframe_insert("scale", frame=t * FPS)
    obj.location = rest
    REST[obj.name] = (rest, pop)
    return t0 + dur


def patch_glb(path):
    """静止姿勢を組み立て済みにし、クリップ名を assemble にする。

    エクスポータは開始フレームの姿勢をノードに書くので、アニメを再生しない
    場面(フォールバック描画など)で部品が分解状態のまま残るのを防ぐ。
    """
    data = open(path, "rb").read()
    jlen = struct.unpack("<I", data[12:16])[0]
    j = json.loads(data[20:20 + jlen])
    rest_by_name = {name: (r, pop) for name, (r, pop) in REST.items()}
    for n in j["nodes"]:
        if n["name"] in rest_by_name:
            r, pop = rest_by_name[n["name"]]
            # Blender(Z-up) -> glTF(Y-up)
            n["translation"] = [r[0], r[2], -r[1]]
            if pop:
                n.pop("scale", None)
    assert len(j["animations"]) == 1, "アニメが 1 クリップに統合されていない"
    j["animations"][0]["name"] = "assemble"
    body = json.dumps(j, separators=(",", ":")).encode()
    body += b" " * (-len(body) % 4)
    rest = data[20 + jlen:]
    out = data[:12] + struct.pack("<I", len(body)) + data[16:20] + body + rest
    out = out[:8] + struct.pack("<I", len(out)) + out[12:]
    open(path, "wb").write(out)


def main():
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.fps = FPS
    sc.frame_start = 0
    sc.frame_end = int(round(CLIP_END * FPS))
    sc.name = "assemble"
    # 線形キーのまま書き出す(サンプリングするとサイズが数倍になる)
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"

    mats = build_materials()
    halves = {}
    for side in "LR":
        e = bpy.data.objects.new("KB_" + side, None)
        sc.collection.objects.link(e)
        e.location = ((HALF_CX[side] - CX) * MM, 0, 0)
        halves[side] = e

    switch_mesh = build_switch(mats)
    cap_meshes = {}
    anim = []  # (obj, rest, kind, tag)

    def case_part(side, name, stl_parts, mirror, delay_kind):
        parts = [(to_half_local(load_stl(stl), side, mirror), mat) for stl, mat in stl_parts]
        me = bm_to_mesh(f"{side}_{name}", parts, mats)
        o = new_object(f"{side}_{name}", me, halves[side])
        anim.append((o, (0, 0, 0), delay_kind, side))
        return o

    for side in "LR":
        mirror = side == "R"
        ref = "Reference_L_do_not_print__"
        case_part(side, "Base", [(f"Case__Base_{side}", "kb_base")], False, "base")
        case_part(side, "PCB", [(ref + "PCB", "kb_pcb")], mirror, "pcb")
        for n in range(1, 5):
            case_part(side, f"Spacer_{n}", [(ref + f"Spacer_{n}", "kb_steel")], mirror, f"spacer{n}")
        case_part(side, "USB", [(ref + "USB_C_receptacle", "kb_steel")], mirror, "usb")
        case_part(side, "TRRS", [(ref + "TRRS_jack_body", "kb_black"), (ref + "TRRS_jack_barrel", "kb_steel")], mirror, "trrs")
        case_part(side, "Plate", [(f"Case__Plate_{side}", "kb_plate")], False, "plate")
        for leg in ("Front", "Back"):
            case_part(side, f"TentLeg_{leg}", [
                (f"TentLeg_{leg}_{side}__Leg_core_red", "kb_red"),
                (f"TentLeg_{leg}_{side}__Leg_shell_black", "kb_black"),
                (f"TentLeg_{leg}_{side}__Leg_stop_pin_steel", "kb_steel"),
            ], False, f"leg_{leg}")
        case_part(side, "Shell", [(f"Case__Shell_{side}", "kb_shell")], False, "shell")
        for name, stl, mat in (("Top_Front", "Top_plate_Front", "kb_black"), ("Top_Back", "Top_plate_Back", "kb_black"),
                               ("Top_Back_inner", "Top_plate_Back_inner", "kb_black"),
                               ("Top_Tab_1", "Top_tab_1", "kb_red"), ("Top_Tab_2", "Top_tab_2", "kb_red")):
            case_part(side, name, [(f"Case__{stl}_{side}", mat)], False, "top_" + name)

        grip = bpy.data.objects.new(f"{side}_grip", None)
        sc.collection.objects.link(grip)
        grip.parent = halves[side]
        gx = 0.0 if side == "L" else 2 * CX
        grip.location = ((gx - HALF_CX[side]) * MM, 0, 8 * MM)
        grip.empty_display_type = "SPHERE"
        grip.empty_display_size = 0.01

    keys = []  # (obj_switch, obj_cap, worldx, y)
    for idx, (col, row, legends, cap) in KEYMAP.items():
        sw_bm = load_stl(f"Reference_L_do_not_print__Switch_{idx}")
        cap_bm = load_stl(f"Reference_L_do_not_print__Keycap_{idx}")
        sw_c, sw_z, sw_yaw, _, _ = placeholder_pose(sw_bm)
        cp_c, cp_z, cp_yaw, cp_w, cp_d = placeholder_pose(cap_bm)
        one_half = cp_d - cp_w > 1.0
        mesh_key = ("1.5u" if one_half else "1u", None)
        for side in "LR":
            mirror = side == "R"
            sign = -1 if mirror else 1

            def local(c):
                x = 2 * CX - c.x if mirror else c.x
                return (x - HALF_CX[side]) * MM, (c.y - CY) * MM

            lx, ly = local(sw_c)
            sw = new_object(f"{side}_Switch_{idx:02d}", switch_mesh, halves[side], (lx, ly, sw_z * MM), sign * sw_yaw)
            cap_color = cap
            if "/" in cap:
                cap_color = cap.split("/")[1] if mirror else cap.split("/")[0]
            mkey = (cap_color, one_half)
            if mkey not in cap_meshes:
                cap_meshes[mkey] = build_keycap(f"kb_cap_{'15u' if one_half else '1u'}_{cap_color}",
                                                cp_w if one_half else 18.1, cp_d if one_half else 18.1,
                                                "kb_cap_" + cap_color, mats)
            lx, ly = local(cp_c)
            kc = new_object(f"{side}_Key_{idx:02d}", cap_meshes[mkey], halves[side], (lx, ly, cp_z * MM), sign * cp_yaw)
            kc["side"] = side
            kc["index"] = idx
            kc["col"] = col
            kc["row"] = row
            kc["legend"] = legends[1 if mirror else 0]
            kc["cap"] = cap_color
            wx = 2 * CX - cp_c.x if mirror else cp_c.x
            keys.append((sw, kc, wx, cp_c.y))
            print(f"pose {side} K{idx}: yaw={math.degrees(sign * cp_yaw):.1f} w={cp_w:.2f} d={cp_d:.2f}")

    # ---- アニメーション ----
    # (開始, 所要, 離れ幅) と L→R の遅延。タイムラインは設計メモの順序に従う
    plan = {
        "base": (0.00, 0.85, 0.30), "pcb": (0.50, 0.70, 0.26), "usb": (1.00, 0.60, 0.18), "trrs": (1.10, 0.60, 0.18),
        "plate": (1.35, 0.70, 0.24), "shell": (2.30, 0.75, 0.26),
        "top_Top_Front": (2.95, 0.55, 0.20), "top_Top_Back": (3.05, 0.55, 0.20), "top_Top_Back_inner": (3.15, 0.55, 0.20),
        "top_Top_Tab_1": (3.55, 0.40, 0.12), "top_Top_Tab_2": (3.60, 0.40, 0.12),
    }
    for n in range(1, 5):
        plan[f"spacer{n}"] = (0.80 + 0.07 * n, 0.55, 0.22)
    plan["leg_Back"] = (1.95, 0.60, 0.0)
    plan["leg_Front"] = (2.05, 0.60, 0.0)
    for o, rest, kind, side in anim:
        t0, dur, off = plan[kind]
        t0 += 0.10 if side == "R" else 0.0
        if kind.startswith("leg_"):
            # 脚は半分の外側へ引き出した位置から差し込む。上から落とすと壁に刺さって見えるため
            sgn = -1 if side == "L" else 1
            animate(o, rest, t0, dur, (sgn * 0.12, 0, 0.03))
        else:
            animate(o, rest, t0, dur, (0, 0, off))

    keys.sort(key=lambda k: (round(k[2], 1), -k[3]))
    n = len(keys)
    seats_sw, seats_cap = [], []
    for i, (sw, kc, _, _) in enumerate(keys):
        s0 = 3.75 + i * 1.45 / (n - 1)
        seat = animate(sw, sw.location, s0, 0.38, (0, 0, 0.07), dip=0.0005, tail=0.1, pop=True)
        sw["seat"] = round(seat, 3)
        c0 = 5.0 + i * 2.45 / (n - 1)
        seat = animate(kc, kc.location, c0, 0.45, (0, 0, 0.10), dip=0.0005, tail=0.1, pop=True)
        kc["seat"] = round(seat, 3)
        seats_sw.append(sw["seat"])
        seats_cap.append(kc["seat"])
    print(f"seat switches {min(seats_sw)}..{max(seats_sw)} caps {min(seats_cap)}..{max(seats_cap)}")

    sc.frame_set(sc.frame_end)
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    uniq = sum(len(m.polygons) for m in bpy.data.meshes)
    print(f"polys(faces) instanced={tris} unique={uniq}")

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    bpy.ops.export_scene.gltf(
        filepath=RAW_GLB, export_format="GLB", export_yup=True, export_extras=True,
        export_animations=True, export_animation_mode="ACTIVE_ACTIONS", export_force_sampling=False,
        export_apply=False, export_cameras=False, export_lights=False,
    )
    patch_glb(RAW_GLB)
    print("exported", RAW_GLB)


main()
