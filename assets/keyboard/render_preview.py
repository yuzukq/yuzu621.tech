"""keyboard.blend をタイムラインの任意の時刻でレンダリングする(確認用・静止画用)。

実行: Blender -b keyboard.blend -P render_preview.py -- <出力ディレクトリ> <静止画 0|1> <時刻...>
静止画モード(1)は透過背景・LED の青い照り返し付きで keyboard-still を書き出す。
"""
import bpy
import math
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
out_dir, still = argv[0], argv[1] == "1"
times = [float(t) for t in argv[2:]]
sc = bpy.context.scene
FPS = sc.render.fps

for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        sc.render.engine = engine
        break
    except TypeError:
        continue

sc.render.resolution_x, sc.render.resolution_y = (1200, 700) if still else (960, 560)
sc.render.film_transparent = still
sc.view_settings.view_transform = "Standard"
if not hasattr(sc.eevee, "taa_render_samples"):
    pass
else:
    sc.eevee.taa_render_samples = 48

world = bpy.data.worlds.new("w") if not sc.world else sc.world
sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.55, 0.58, 0.62, 1) if not still else (0.8, 0.82, 0.85, 1)
bg.inputs["Strength"].default_value = 0.35

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
cam.data.lens = 43 if still else 60
sc.camera = cam
if still:
    cam.location = (0.0, -0.27, 0.36)
    target = Vector((0, 0.0, 0.0))
else:
    cam.location = (0.0, -0.42, 0.50)
    target = Vector((0, 0.0, 0.03))
cam.rotation_euler = (target - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()


def area(loc, energy, size):
    ld = bpy.data.lights.new("a", "AREA")
    ld.energy, ld.size = energy, size
    o = bpy.data.objects.new("a", ld)
    sc.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


area((-0.25, -0.25, 0.45), 6, 0.5)
area((0.3, -0.1, 0.35), 3, 0.4)
area((0.0, 0.3, 0.3), 2.5, 0.5)

if still:
    # 実際の LED は PCB 側にあるので、キーの前縁の下に弱い青い点光源を置いて筐体への照り返しを出す
    for o in list(bpy.data.objects):
        if "_Switch_" in o.name:
            p = o.matrix_world.translation
            ld = bpy.data.lights.new("led", "POINT")
            ld.color = (0.25, 0.45, 1.0)
            ld.energy = 0.05
            ld.shadow_soft_size = 0.004
            lo = bpy.data.objects.new("led", ld)
            sc.collection.objects.link(lo)
            lo.location = p + Vector((0, -0.007, 0.007))

for t in times:
    sc.frame_set(int(round(t * FPS)))
    sc.render.filepath = f"{out_dir}/{'still' if still else 't%.2f' % t}.png"
    bpy.ops.render.render(write_still=True)
