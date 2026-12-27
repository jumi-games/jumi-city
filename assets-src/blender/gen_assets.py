#!/usr/bin/env python3
"""焗米 Blender 資產工廠 (2026-12-27)。
bpy headless 建模 -> GLB 到 city3d/props/，可重跑批量產道具。
跑法: ~/workspace/tools/blender/blender-4.5.3-linux-x64/blender -b --factory-startup \
        --python assets-src/blender/gen_assets.py -- [cat|can|stall|scooter|shop|car|keyart|all]
座標約定: Blender Z-up，正面朝 -Y；glTF 匯出後 Y-up、正面朝 +Z（與 props.ts 一致）。
貓的節點名是 runtime 動畫介面: leg0..3 / head / earL / earR / tail0..3 / spike0..6，
city3d/index.html 依名綁 catParts，不准改名。
"""
import bpy, math, os, subprocess, sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'city3d', 'props')
QA = os.path.join(os.path.dirname(__file__), 'qa')
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
os.makedirs(OUT, exist_ok=True); os.makedirs(QA, exist_ok=True)

MATS = {}
def mat(name, rgb, rough=0.85, metal=0.0, emit=None, emit_s=0.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        bsdf.inputs['Emission Color'].default_value = (*emit, 1)
        bsdf.inputs['Emission Strength'].default_value = emit_s
    MATS[name] = m; return m

def srgb(hexv):
    c = [int(hexv[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

def M(name, hexv, **kw): return mat(name, srgb(hexv), **kw)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()

def finish(obj, material, parent=None, smooth=True, bevel=0.0):
    if material: obj.data.materials.append(material)
    if smooth and obj.type == 'MESH':
        for p in obj.data.polygons: p.use_smooth = True
    if bevel > 0:
        mod = obj.modifiers.new('bev', 'BEVEL'); mod.width = bevel; mod.segments = 1  # fleet LOD: 1-seg bevel reads same at street distance
    if parent:
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True); parent.select_set(True)
        bpy.context.view_layer.objects.active = parent
        bpy.ops.object.parent_set(type='OBJECT', keep_transform=True)
    return obj

def empty(name, loc, parent=None):
    o = bpy.data.objects.new(name, None); o.empty_display_size = 0.1
    o.location = loc; bpy.context.collection.objects.link(o)
    if parent:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True); parent.select_set(True)
        bpy.context.view_layer.objects.active = parent
        bpy.ops.object.parent_set(type='OBJECT', keep_transform=True)
    return o

def sphere(name, loc, scale, material, parent=None, seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=max(8, seg // 2),
                                         radius=1, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = scale
    return finish(o, material, parent)

def box(name, loc, size, material, parent=None, rot=(0, 0, 0), bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = size; o.rotation_euler = rot
    return finish(o, material, parent, smooth=False, bevel=bevel)

def cyl(name, loc, radius, depth, material, parent=None, rot=(0, 0, 0), verts=24, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc)
    o = bpy.context.active_object; o.name = name; o.rotation_euler = rot; o.scale = scale
    return finish(o, material, parent)

def cone(name, loc, r1, r2, depth, material, parent=None, rot=(0, 0, 0), verts=24, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc)
    o = bpy.context.active_object; o.name = name; o.rotation_euler = rot; o.scale = scale
    return finish(o, material, parent)

def torus(name, loc, major, minor, material, parent=None, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_segments=16, minor_segments=5,
                                     major_radius=major, minor_radius=minor, location=loc)
    o = bpy.context.active_object; o.name = name; o.rotation_euler = rot; o.scale = scale
    return finish(o, material, parent)

def text_mesh(name, body, loc, size, material, parent=None, rot=(math.pi/2, 0, 0), extrude=0.04):
    bpy.ops.object.text_add(location=loc, rotation=rot)
    o = bpy.context.active_object; o.name = name
    o.data.body = body; o.data.size = size; o.data.extrude = extrude
    o.data.align_x = 'CENTER'; o.data.align_y = 'CENTER'
    if os.path.exists(FONT):
        o.data.font = bpy.data.fonts.load(FONT)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object; o.name = name
    return finish(o, material, parent, smooth=False)

def export(name, mode='optimize'):
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB',
                              export_apply=True, export_yup=True)
    # meshopt 壓縮 (runtime 需 MeshoptDecoder, props.ts/index 已接)。
    # cat 只壓不 flatten/join, 保住 leg/head/tail 節點名給動畫; 道具可全 optimize。
    tmp = path + '.opt.glb'
    cmd = ['npx', '-y', '@gltf-transform/cli']
    if mode == 'meshopt':
        cmd += ['meshopt', path, tmp, '--level', 'high']
    elif mode == 'car':  # 保 wheel 節點名, 但可 weld/simplify/quantize
        cmd += ['optimize', path, tmp, '--compress', 'meshopt',
                '--flatten', 'false', '--join', 'false', '--instance', 'false',
                '--simplify', 'true', '--simplify-ratio', '0.16',
                '--simplify-error', '0.012', '--palette', 'false']  # fleet LOD: ~1.5k tris/car, instanced hundreds
    else:
        cmd += ['optimize', path, tmp, '--compress', 'meshopt',
                '--simplify', 'true', '--simplify-ratio', '0.35',
                '--simplify-error', '0.002', '--palette', 'false']  # palette 會把顏色烤進頂點色, props.ts 只讀材質色
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode == 0 and os.path.exists(tmp):
        os.replace(tmp, path)
    else:
        print('OPTIMIZE FAIL', name, r.stderr[-300:])
    tris = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            dg = bpy.context.evaluated_depsgraph_get()
            ev = o.evaluated_get(dg)
            tris += sum(len(p.vertices) - 2 for p in ev.data.polygons)
    print(f'EXPORT {name}.glb {os.path.getsize(path)} bytes ~{tris} tris')
    return path

def look_at(cam, target):
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def render_preview(name, cam_loc, target, res=(900, 700), sun_rot=(0.9, 0.2, 0.6), bg='2a3550'):
    if os.environ.get('SKIP_RENDER'): return
    scene = bpy.context.scene
    # headless 無 EGL/GPU: Cycles CPU 低取樣 + OIDN 降噪
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 28
    scene.cycles.use_denoising = True
    scene.cycles.device = 'CPU'
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('W'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (*srgb(bg), 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.7
    bpy.ops.object.light_add(type='SUN', location=(5, -6, 9))
    sun = bpy.context.active_object; sun.data.energy = 3.2; sun.rotation_euler = sun_rot
    bpy.ops.object.light_add(type='POINT', location=(-4, -5, 4))
    fill = bpy.context.active_object; fill.data.energy = 60; fill.data.color = (1, 0.85, 0.7)
    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 42
    look_at(cam, target)
    scene.render.filepath = os.path.join(QA, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('RENDER', scene.render.filepath)

# ---------------- 焗米貓 ----------------
def build_cat():
    """焗米 likeness 版 (2026-12-27 重修): 對照真照片/像素 ref。
    瘦長身、窄長臉、頭不大、一耳微垂、鼻樑白 blaze、白胸腹襪、
    淺奶橘淡虎斑、小眼半瞇、左眼(貓左=+X, 正面畫面右)整顆霧、
    右眼深棕小塊霧, 永遠不修好。總尺寸守舊版 ±15% (舊: 身寬1.9
    頭寬1.9 耳尖z3.94 尾頂z4.63 鼻y-2.93; 新: 身寬1.44 頭寬1.20
    耳尖z~3.57 尾頂z~4.40 鼻y~-2.67)。歪頭由 runtime rotation,
    模型保持正 (QA 渲染時才套傾斜)。節點名不准改。"""
    reset()
    orange = M('cat-orange', 'd99a52', rough=0.94)   # 淺奶橘 (照片取色降飽和)
    stripe = M('cat-dark', 'c08343', rough=0.94)     # 淡虎斑, 低對比
    cream = M('cat-cream', 'fff3df', rough=0.94)
    pink = M('cat-pink', 'c97a86', rough=0.75)       # 小粉鼻, 灰粉
    inner = M('cat-inner-ear', 'e8b7ac', rough=0.85)
    eye_fog = M('eye-fog', 'c9dde8', rough=0.35, emit=srgb('8fb2c4'), emit_s=0.18)
    eye_brown = M('eye-brown', '3d2417', rough=0.3)
    fog_white = M('fog-white', 'e3eef4', rough=0.45, emit=srgb('c4d8e4'), emit_s=0.15)
    whisker = M('whisker', 'f5efe2', rough=0.6)
    root = empty('jumi-cat', (0, 0, 0))

    def shaped(name, loc, scale, material, parent, fn, seg=24):
        o = sphere(name, loc, scale, material, parent, seg=seg)
        for v in o.data.vertices:
            v.co = fn(v.co)
        o.data.update()
        return o

    # 身體: 瘦長橢球 (胸窄臀略寬、背平) + 白腹/白胸柱 + 淡虎斑
    def body_fn(c):
        x, y, z = c.x, c.y, c.z
        x *= 0.90 if y < -0.3 else (1.04 if y > 0.4 else 1.0)
        if z > 0.55: z = 0.55 + (z - 0.55) * 0.72      # 背壓平
        if z < -0.4: z = -0.4 + (z + 0.4) * 1.12       # 肚微垂
        return (x, y, z)
    shaped('body', (0, 0.18, 1.62), (0.72, 1.52, 0.74), orange, root, body_fn)
    sphere('rump', (0, 1.18, 1.62), (0.66, 0.66, 0.72), orange, root)
    sphere('neck', (0, -1.12, 1.80), (0.46, 0.55, 0.48), orange, root)
    sphere('belly', (0, 0.28, 1.08), (0.54, 1.22, 0.48), cream, root)
    sphere('chest', (0, -1.26, 1.58), (0.30, 0.44, 0.52), cream, root)
    sphere('throat', (0, -1.50, 1.88), (0.30, 0.36, 0.46), cream, root)
    for s in (-1, 1):  # 側腹虎斑: 貼身斜紋, 不是整圈環
        for i, (y, z) in enumerate(((-0.78, 1.82), (-0.28, 1.88), (0.28, 1.90), (0.84, 1.86))):
            o = sphere(f'flank{s}-{i}', (s * 0.54, y, z), (0.12, 0.07, 0.38), stripe, root, seg=12)
            o.rotation_euler = (0.38, 0, 0)
        for i, (y, z) in enumerate(((-0.52, 1.58), (0.02, 1.62), (0.58, 1.60))):
            o = sphere(f'flanklow{s}-{i}', (s * 0.55, y, z), (0.11, 0.06, 0.30), stripe, root, seg=12)
            o.rotation_euler = (0.30, 0, 0)
    # 背毛刺 (蓄力炸毛, runtime scale 控制)
    for i in range(7):
        sp = cone(f'spike{i}', (0, -1.0 + i * 0.42, 2.34 - abs(i - 3) * 0.09),
                  0.26, 0.02, 1.05, stripe, root, rot=(0.45, 0, 0), verts=10)
        sp.scale = (0.001, 0.001, 0.001)

    # 頭: 窄長臉 (下顎收窄、額頭平), 頭寬1.20 = 身寬0.83
    head = empty('head', (0, -1.82, 2.40), root)
    H = lambda x, y, z: (x, -1.82 + y, 2.40 + z)
    def skull_fn(c):
        x, y, z = c.x, c.y, c.z
        if z < 0: x *= 1.0 + 0.38 * z                   # 下臉/下顎收窄
        if z > 0.55: z = 0.55 + (z - 0.55) * 0.55       # 額頭壓平
        if y < -0.55 and z > 0.1: y *= 0.92             # 額面不凸
        return (x, y, z)
    shaped('skull', H(0, 0, 0), (0.60, 0.62, 0.72), orange, head, skull_fn)
    for s in (-1, 1):
        sphere(f'cheek{s}', H(s * 0.28, -0.22, -0.36), (0.17, 0.20, 0.22), cream, head)
    sphere('muzzle', H(0, -0.52, -0.34), (0.24, 0.25, 0.21), cream, head)
    sphere('chin', H(0, -0.42, -0.58), (0.19, 0.21, 0.15), cream, head)
    # 白 blaze: 鼻樑往上收窄三角, 貼臉曲面
    bridge = sphere('nose-bridge', H(0, -0.56, -0.14), (0.13, 0.17, 0.28), cream, head)
    bridge.rotation_euler = (0.18, 0, 0)  # 補鼻樑凹面, 臉拉長
    blaze_rows = [(-0.30, 0.13, -0.72), (-0.12, 0.115, -0.635), (0.02, 0.09, -0.59),
                  (0.14, 0.055, -0.56), (0.24, 0.0, -0.535)]  # (z, 半寬, y)
    verts, faces = [], []
    for z, w, y in blaze_rows:
        if w > 0: verts += [(-w, y, z), (w, y, z)]
        else: verts += [(0, y, z)]
    faces = [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6), (6, 7, 8)]
    me = bpy.data.meshes.new('blaze')
    me.from_pydata([H(*v) for v in verts], [], faces); me.update()
    blaze = bpy.data.objects.new('blaze', me)
    bpy.context.collection.objects.link(blaze)
    sol = blaze.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.016
    finish(blaze, cream, head)
    sphere('nose', H(0, -0.79, -0.22), (0.085, 0.05, 0.058), pink, head, seg=14)
    mouth_m = M('mouth', '7a4636', rough=0.85)
    box('mouth', H(0, -0.77, -0.42), (0.15, 0.02, 0.022), mouth_m, head, bevel=0.008)
    box('philtrum', H(0, -0.795, -0.33), (0.018, 0.02, 0.09), mouth_m, head, bevel=0.006)
    # 眼: 小 (寬0.21=頭寬1/6) 半瞇; 貓左(+X)整顆霧, 貓右深棕+小塊霧
    for s, nm, em in ((1, 'eyeL', eye_fog), (-1, 'eyeR', eye_brown)):
        sphere(nm + '-rim', H(s * 0.27, -0.485, 0.06), (0.118, 0.04, 0.102), eye_brown, head, seg=16)
        sphere(nm, H(s * 0.27, -0.51, 0.06), (0.105, 0.055, 0.09), em, head, seg=16)
        sphere(nm + '-lid', H(s * 0.27, -0.50, 0.115), (0.115, 0.05, 0.06), orange, head, seg=16)
    sphere('fogR', H(-0.29, -0.55, 0.085), (0.055, 0.02, 0.045), fog_white, head, seg=12)
    # 額頭 M 紋 + 頰紋 (淡)
    for s in (-1, 1):
        sphere(f'brow{s}', H(s * 0.19, -0.47, 0.34), (0.035, 0.04, 0.09), stripe, head, seg=10)
        sphere(f'browin{s}', H(s * 0.065, -0.48, 0.37), (0.03, 0.04, 0.08), stripe, head, seg=10)
        for i, z in enumerate((-0.10, -0.26)):
            o = sphere(f'cheekstripe{s}-{i}', H(s * 0.375, -0.36, z),
                       (0.12, 0.04, 0.028), stripe, head, seg=10)
            o.rotation_euler = (0, s * 0.5, s * (0.15 + i * 0.12))
    # 耳: 圓鈍三角; 畫面左耳(-X, 如照片)微垂外翻, 右耳立
    for s, nm in ((-1, 'earL'), (1, 'earR')):
        ear = empty(nm, H(s * 0.38, 0.02, 0.56), head)
        if s < 0:  # 垂耳: 烘進 mesh 旋轉, runtime 只洗 ear.rotation.x
            rot, ctr = (0.30, -0.48, 0), H(-0.46, 0.0, 0.70)
        else:
            rot, ctr = (-0.06, 0.20, 0), H(0.40, 0.04, 0.76)
        cone(nm + '-outer', ctr, 0.28, 0.10, 0.50, orange, ear,
             rot=rot, verts=18, scale=(1.15, 0.48, 1))
        cone(nm + '-inner', (ctr[0] - s * 0.02, ctr[1] - 0.09, ctr[2] - 0.07),
             0.10, 0.03, 0.26, inner, ear, rot=rot, verts=14, scale=(1, 0.35, 1))
        for w in range(2):  # 鬍鬚細而少
            cyl(f'whisker{s}{w}', H(s * 0.55, -0.60, -0.30 + w * 0.13), 0.006, 0.68,
                whisker, head, rot=(0, math.pi / 2 + s * 0.18, s * (0.10 - w * 0.16)), verts=5)
    # 腿: 瘦長 + 白襪小爪 (無粉肉球, 趾縫細線)
    for i, (lx, ly) in enumerate(((-0.42, -0.95), (0.42, -0.95), (-0.46, 1.02), (0.46, 1.02))):
        leg = empty(f'leg{i}', (lx, ly, 1.30), root)
        sphere(f'leg{i}-upper', (lx, ly, 0.82), (0.20, 0.24, 0.62), orange, leg)
        if i >= 2:
            th = sphere(f'leg{i}-thigh', (lx * 1.05, ly + 0.10, 1.12),
                        (0.23, 0.40, 0.48), orange, leg)
            th.rotation_euler = (0.28, 0, 0)
        for j, z in enumerate((1.02, 0.84) if i < 2 else (0.92,)):
            torus(f'leg{i}-stripe{j}', (lx, ly, z), 0.175, 0.016, stripe, leg,
                  scale=(1, 1.15, 1))
        sphere(f'leg{i}-sock', (lx, ly - 0.02, 0.36), (0.165, 0.195, 0.34), cream, leg)
        sphere(f'leg{i}-paw', (lx, ly - 0.11, 0.13), (0.20, 0.30, 0.13), cream, leg)
        for t in (-1, 1):
            box(f'leg{i}-toe{t}', (lx + t * 0.075, ly - 0.37, 0.19),
                (0.016, 0.09, 0.018), stripe, leg, bevel=0.006)
    # 尾巴: 細長四節鏈 + 環紋 + 白尖 (首子物件須為 mesh, runtime 取 tailMeshes)
    parent = root; pos = (0, 1.78, 1.92)
    tail_steps = [(0.34, 0.50), (0.28, 0.58), (0.18, 0.62), (0.10, 0.60)]  # 往上收彎
    for i in range(4):
        dy, dz = tail_steps[i]; ang = -math.atan2(dy, dz)
        seg = empty(f'tail{i}', pos, parent)
        r = 0.185 - i * 0.02
        tm = sphere(f'tail{i}-mesh', (pos[0], pos[1] + dy / 2, pos[2] + dz / 2),
                    (r, r, 0.50), orange, seg)
        if i == 3:
            tip = sphere('tail3-tip', (pos[0], pos[1] + dy * 1.15, pos[2] + dz * 1.15),
                         (0.105, 0.105, 0.27), cream, seg)
            tip.rotation_euler = (ang, 0, 0)
        tm.rotation_euler = (ang, 0, 0)  # 長軸沿節間方向, 不斷珠
        if i in (0, 1, 2):
            torus(f'tail{i}-ring', (pos[0], pos[1] + dy * 0.78, pos[2] + dz * 0.78),
                  r - 0.006, 0.018, stripe, seg, rot=(ang, 0, 0))
        parent = seg; pos = (pos[0], pos[1] + dy, pos[2] + dz)
    return root

def cat_job():
    build_cat()
    export('jumi-cat', 'meshopt')
    bpy.data.objects['head'].rotation_euler = (0.14, -0.16, 0)  # QA 套 runtime 歪頭朝下
    render_preview('preview-cat', (5.2, -7.8, 3.8), (0, -0.2, 1.8))

def cat_views():
    """likeness 三視圖 QA: 正/側/四分之三, 中性背景低取樣。"""
    build_cat()
    bpy.data.objects['head'].rotation_euler = (0.14, -0.16, 0)
    os.makedirs(os.path.join(QA, 'env'), exist_ok=True)
    box('qa-ground', (0, 0, -0.04), (30, 30, 0.05), M('qa-ground', 'b9bec6', rough=0.95), bevel=0)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 16
    scene.cycles.use_denoising = True; scene.cycles.device = 'CPU'
    scene.render.resolution_x, scene.render.resolution_y = 640, 640
    world = bpy.data.worlds.new('W'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (*srgb('c9ced4'), 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    bpy.ops.object.light_add(type='SUN', location=(5, -6, 9))
    sun = bpy.context.active_object; sun.data.energy = 3.0
    sun.rotation_euler = (0.9, 0.2, 0.6)
    bpy.ops.object.light_add(type='POINT', location=(-4, -5, 4))
    fill = bpy.context.active_object; fill.data.energy = 50; fill.data.color = (1, 0.9, 0.8)
    bpy.ops.object.camera_add()
    cam = bpy.context.active_object; scene.camera = cam; cam.data.lens = 48
    for name, loc, tgt in (('cat-front', (0, -8.4, 2.4), (0, -0.3, 2.0)),
                           ('cat-side', (8.8, 0.1, 2.4), (0, 0.1, 2.0)),
                           ('cat-34', (5.0, -6.8, 3.6), (0, -0.2, 1.9))):
        cam.location = loc; look_at(cam, tgt)
        scene.render.filepath = os.path.join(QA, 'env', name + '.png')
        bpy.ops.render.render(write_still=True)
        print('RENDER', scene.render.filepath)

# ---------------- 罐頭 ----------------
def build_can():
    reset()
    body = M('can-red', 'd84a5a', rough=0.35, metal=0.55)
    label = M('can-label', 'fff1d6', rough=0.6)
    gold = M('can-gold', 'e8b84a', rough=0.3, metal=0.8)
    silver = M('can-silver', 'c9ccd4', rough=0.25, metal=0.9)
    root = empty('can', (0, 0, 0))
    cyl('can-body', (0, 0, 0.4), 0.32, 0.8, body, root, verts=36)
    cyl('can-label', (0, 0, 0.42), 0.328, 0.44, label, root, verts=36)
    cyl('can-stripe', (0, 0, 0.42), 0.332, 0.12, gold, root, verts=36)
    torus('can-rim-top', (0, 0, 0.8), 0.3, 0.035, silver, root)
    torus('can-rim-bot', (0, 0, 0.02), 0.3, 0.035, silver, root)
    cyl('can-lid', (0, 0, 0.8), 0.29, 0.03, silver, root, verts=36)
    torus('can-tab', (0, -0.1, 0.85), 0.09, 0.022, silver, root, rot=(0.4, 0, 0), scale=(1, 1.4, 1))
    sphere('can-paw', (0, -0.33, 0.42), (0.11, 0.03, 0.1), body, root)
    for dx in (-0.13, -0.045, 0.045, 0.13):
        sphere('can-toe', (dx, -0.325, 0.56), (0.045, 0.025, 0.06), body, root)
    return root

# ---------------- 夜市攤車 (取代 stall-red/yellow/teal, 同尺寸) ----------------
def build_stall(accent_hex, name):
    reset()
    accent = M('stall-accent', accent_hex, rough=0.7)
    cream = M('stall-cream', 'fff1d6', rough=0.8)
    wood = M('stall-wood', '9a6a44', rough=0.9)
    steel = M('stall-steel', 'b8bcc4', rough=0.35, metal=0.8)
    dark = M('stall-dark', '3a3340', rough=0.9)
    glow = M('stall-glow', 'ffd9a0', rough=0.5, emit=srgb('ffb85a'), emit_s=2.2)
    root = empty(name, (0, 0, 0))
    # 車體 + 檯面 + 櫃門縫 + 把手
    box('cart', (0, 0.05, 0.72), (3.0, 1.35, 1.3), accent, root, bevel=0.06)
    box('counter', (0, -0.1, 1.42), (3.3, 1.7, 0.12), steel, root, bevel=0.03)
    for x in (-0.95, 0, 0.95):
        box('cabinet', (x, -0.64, 0.72), (0.82, 0.04, 0.95), cream, root, bevel=0.02)
        cyl('handle', (x + 0.3, -0.7, 0.95), 0.03, 0.3, steel, root, rot=(0, 0, math.pi/2), verts=10)
    # 輪子 + 支腳
    for x in (-1.25, 1.25):
        cyl('wheel', (x, 0.15, 0.34), 0.34, 0.14, dark, root, rot=(0, math.pi/2, 0), verts=24)
        cyl('hub', (x, 0.15, 0.34), 0.13, 0.17, steel, root, rot=(0, math.pi/2, 0), verts=16)
    for x in (-1.35, 1.35):
        cyl('leg', (x, -0.55, 0.3), 0.045, 0.62, steel, root, rot=(0.25, 0, 0), verts=10)
    # 四柱 + 條紋雨棚 (斜面) + 波浪邊
    for x in (-1.55, 1.55):
        for y in (-0.75, 0.6):
            cyl('pole', (x, y, 1.95), 0.05, 1.15, steel, root, verts=10)
    for i in range(7):
        x = -1.62 + i * 0.54
        box('awning', (x, -0.12, 2.52), (0.54, 1.95, 0.07),
            accent if i % 2 == 0 else cream, root, rot=(0.32, 0, 0), bevel=0.02)
        sphere('scallop', (x, -1.02, 2.22), (0.27, 0.06, 0.16),
               accent if i % 2 == 0 else cream, root)
    # 招牌 + 燈泡串 + 蒸籠 + 罐頭排 + 菜單牌
    box('sign', (0, -0.9, 1.98), (2.4, 0.08, 0.46), cream, root, bevel=0.03)
    text_mesh('sign-text', '焗米攤', (0, -0.97, 1.98), 0.62, accent, root)
    for i in range(9):
        x = -1.5 + i * 0.375
        sphere('bulb', (x, -0.95, 1.78 - abs(i - 4) * 0.015), (0.055,)*3, glow, root, seg=12)
    for i in range(3):
        cyl('steamer', (-1.1, -0.15, 1.58 + i * 0.17), 0.34, 0.15, wood, root, verts=20)
    cyl('steamer-lid', (-1.1, -0.15, 2.12), 0.3, 0.08, wood, root, verts=20)
    for i in range(5):
        cyl('mini-can', (0.35 + i * 0.3, -0.45, 1.62), 0.11, 0.28,
            M('mini-red', 'd84a5a', rough=0.4, metal=0.4), root, verts=16)
    box('menu', (1.35, -0.5, 1.78), (0.5, 0.04, 0.62), cream, root, rot=(-0.15, 0, 0), bevel=0.02)
    for i in range(4):
        box('menu-line', (1.35, -0.53, 1.92 - i * 0.13), (0.36, 0.02, 0.05), dark, root, bevel=0.01)
    box('stool', (0.9, -1.05, 0.28), (0.55, 0.5, 0.1), accent, root, bevel=0.04)
    cyl('stool-leg', (0.9, -1.05, 0.13), 0.05, 0.26, steel, root, verts=10)
    return root

# ---------------- 機車 (取代 scooter-*, 同尺寸) ----------------
def build_scooter(body_hex, name):
    reset()
    body = M('scooter-body', body_hex, rough=0.35, metal=0.25)
    cream = M('scooter-cream', 'fff4e2', rough=0.5)
    dark = M('scooter-dark', '2e2a33', rough=0.9)
    seat_m = M('scooter-seat', '4a3428', rough=0.85)
    chrome = M('scooter-chrome', 'd4d8e0', rough=0.2, metal=0.9)
    glow = M('scooter-lamp', 'fff2c8', rough=0.4, emit=srgb('ffe9a8'), emit_s=1.6)
    red_glow = M('scooter-tail', 'ff4a5a', rough=0.4, emit=srgb('ff2a3a'), emit_s=1.2)
    root = empty(name, (0, 0, 0))
    for y, r in ((-0.72, 0.3), (0.78, 0.3)):  # 前/後輪
        torus('tire', (0, y, r), r - 0.07, 0.085, dark, root, rot=(0, math.pi/2, 0))
        cyl('rim', (0, y, r), r - 0.12, 0.07, chrome, root, rot=(0, math.pi/2, 0), verts=20)
        for a in range(3):
            box('spoke', (0, y, r), (0.05, (r-0.1)*2, 0.05), chrome, root,
                rot=(a * math.pi/3, 0, 0), bevel=0.01)
    # 前擋泥板 + 前叉 + 龍頭罩 + 車燈 + 後照鏡
    for a in (-1.05, -0.55, 0, 0.55, 1.05):  # 前擋泥板弧 (分段盒, 全環會變白邊圈)
        box('fender', (0, -0.72 + math.sin(a) * 0.37, 0.3 + math.cos(a) * 0.37),
            (0.24, 0.2, 0.07), body, root, rot=(-a, 0, 0), bevel=0.03)
    cyl('fork', (0, -0.66, 0.72), 0.045, 0.85, chrome, root, rot=(0.32, 0, 0), verts=12)
    sphere('legshield', (0, -0.52, 0.95), (0.34, 0.2, 0.55), body, root)
    sphere('shield-trim', (0, -0.68, 1.05), (0.2, 0.08, 0.34), cream, root)
    cyl('stem', (0, -0.5, 1.4), 0.05, 0.32, chrome, root, rot=(0.3, 0, 0), verts=12)
    cyl('handlebar', (0, -0.44, 1.6), 0.035, 0.72, chrome, root, rot=(0, 0, math.pi/2), verts=12)
    for s in (-1, 1):
        cyl('grip', (s*0.36, -0.44, 1.6), 0.05, 0.16, dark, root, rot=(0, 0, math.pi/2), verts=12)
        cyl('mirror-stem', (s*0.3, -0.46, 1.78), 0.02, 0.34, chrome, root,
            rot=(0, s*-0.35, 0), verts=8)
        sphere('mirror', (s*0.38, -0.46, 1.95), (0.11, 0.03, 0.09), chrome, root)
    sphere('headlamp', (0, -0.62, 1.52), (0.15, 0.1, 0.15), glow, root)
    torus('lamp-ring', (0, -0.66, 1.52), 0.15, 0.03, chrome, root, rot=(math.pi/2, 0, 0))
    # 地板 + 車身 + 座墊 + 後箱 + 排氣管 + 尾燈 + 車牌
    box('floor', (0, -0.05, 0.42), (0.52, 0.85, 0.1), dark, root, bevel=0.04)
    sphere('rear-body', (0, 0.55, 0.78), (0.36, 0.62, 0.42), body, root)
    sphere('side-panel', (0, 0.62, 0.72), (0.4, 0.45, 0.3), cream, root)
    box('seat', (0, 0.38, 1.18), (0.52, 1.05, 0.18), seat_m, root, bevel=0.09)
    box('topbox', (0, 0.98, 1.32), (0.62, 0.5, 0.48), body, root, bevel=0.1)
    box('topbox-lid', (0, 0.98, 1.58), (0.66, 0.54, 0.1), cream, root, bevel=0.05)
    cyl('exhaust', (0.3, 0.62, 0.34), 0.09, 0.75, chrome, root, rot=(math.pi/2, 0, 0), verts=16)
    sphere('taillight', (0, 1.14, 1.05), (0.13, 0.06, 0.1), red_glow, root)
    box('plate', (0, 1.2, 0.72), (0.34, 0.03, 0.24), cream, root, rot=(0.3, 0, 0), bevel=0.01)
    cyl('stand', (-0.28, 0.25, 0.22), 0.03, 0.5, chrome, root, rot=(0, 0, 0.5), verts=8)
    return root

# ---------------- 店面建築 (新道具 shopfront) ----------------
def build_shop():
    reset()
    wall = M('shop-wall', 'f2e3c8', rough=0.9)
    tile = M('shop-tile', '3f8f86', rough=0.55)
    red = M('shop-red', 'c93a3a', rough=0.7)
    cream = M('shop-cream', 'fff6e0', rough=0.8)
    glass = M('shop-glass', '5f9eb8', rough=0.12, metal=0.2, emit=srgb('ffd9a0'), emit_s=0.18)
    dark = M('shop-dark', '3a3340', rough=0.9)
    steel = M('shop-steel', 'aab0ba', rough=0.4, metal=0.7)
    glow = M('shop-glow', 'ffd9a0', rough=0.5, emit=srgb('ffb85a'), emit_s=2.4)
    root = empty('shopfront', (0, 0, 0))
    box('body', (0, 0.4, 3.0), (10, 2.6, 6.0), wall, root, bevel=0.05)
    box('tile-band', (0, -0.92, 1.0), (10.05, 0.1, 2.0), tile, root, bevel=0.02)
    box('parapet', (0, 0.4, 6.15), (10.3, 2.9, 0.35), red, root, bevel=0.05)
    # 大招牌 + 字 + 燈泡
    box('sign', (0, -1.05, 5.15), (8.6, 0.28, 1.35), red, root, bevel=0.08)
    text_mesh('sign-text', '焗米罐頭行', (0, -1.24, 5.15), 1.7, cream, root, extrude=0.06)
    for i in range(13):
        sphere('sign-bulb', (-4.0 + i * 0.667, -1.22, 4.42), (0.07,)*3, glow, root, seg=12)
    # 直式招牌
    box('vsign', (4.55, -1.25, 3.4), (0.75, 0.22, 2.6), tile, root, bevel=0.06)
    for i, ch in enumerate('罐頭'):
        text_mesh('vsign-text', ch, (4.55, -1.4, 3.95 - i * 1.05), 0.8, cream, root, extrude=0.05)
    # 雨棚條紋 + 支架
    for i in range(10):
        box('awning', (-4.05 + i * 0.9, -1.45, 3.62), (0.9, 1.5, 0.08),
            red if i % 2 == 0 else cream, root, rot=(0.42, 0, 0), bevel=0.02)
    for x in (-4.3, 0, 4.3):
        cyl('awning-arm', (x, -1.5, 3.15), 0.04, 1.5, steel, root, rot=(0.9, 0, 0), verts=8)
    # 玻璃門窗 + 窗框 + 門把 + 室內貨架影
    box('glass', (-1.6, -0.95, 1.7), (5.6, 0.08, 3.0), glass, root, bevel=0.02)
    for i in range(5):
        box('mullion', (-4.3 + i * 1.35, -1.0, 1.7), (0.09, 0.06, 3.0), dark, root, bevel=0.01)
    box('sill', (-1.6, -1.0, 0.22), (5.8, 0.14, 0.16), steel, root, bevel=0.02)
    box('door', (2.6, -0.95, 1.55), (1.5, 0.1, 3.1), tile, root, bevel=0.03)
    box('door-glass', (2.6, -1.02, 2.1), (1.1, 0.05, 1.5), glass, root, bevel=0.02)
    cyl('door-handle', (2.05, -1.1, 1.5), 0.035, 0.55, steel, root, verts=10)
    for i in range(4):  # 窗內罐頭貨架
        for j in range(6):
            cyl('shelf-can', (-3.9 + j * 0.85, -1.04, 0.75 + i * 0.72), 0.16, 0.42,
                M('shelf-red', 'd84a5a', rough=0.4, metal=0.4), root, verts=14)
    # 二樓窗 + 冷氣機 + 水管 + 屋頂水塔
    for x in (-3.4, -1.15, 1.15, 3.4):
        box('win2', (x, -0.95, 4.35), (1.5, 0.08, 0.85), glass, root, bevel=0.02)
        box('win2-frame', (x, -0.98, 4.35), (1.62, 0.05, 0.1), dark, root, bevel=0.01)
    for x in (-2.3, 2.3):
        box('ac', (x, -1.25, 3.95), (1.05, 0.55, 0.75), steel, root, bevel=0.05)
        cyl('ac-fan', (x, -1.55, 3.95), 0.28, 0.05, dark, root, rot=(math.pi/2, 0, 0), verts=24)
        for a in range(3):
            box('ac-blade', (x, -1.58, 3.95), (0.08, 0.03, 0.5), steel, root,
                rot=(0, a * math.pi/3, 0), bevel=0.01)
    cyl('pipe', (-4.85, -0.85, 3.0), 0.09, 6.0, steel, root, verts=12)
    cyl('tank', (3.2, 0.5, 6.85), 0.85, 1.1, steel, root, verts=24)
    cone('tank-lid', (3.2, 0.5, 7.55), 0.9, 0.15, 0.35, red, root, verts=24)
    # 門口罐頭堆 + 盆栽
    for i, (x, z) in enumerate(((-4.2, 0.45), (-3.55, 0.45), (-3.9, 1.25))):
        cyl('door-can', (x, -1.5, z), 0.3, 0.75, M('door-red', 'd84a5a', rough=0.35, metal=0.5),
            root, verts=24)
        cyl('door-can-label', (x, -1.5, z), 0.308, 0.36, cream, root, verts=24)
    cyl('pot', (4.2, -1.5, 0.35), 0.42, 0.7, M('pot', 'b45a3a', rough=0.9), root, verts=18)
    sphere('plant', (4.2, -1.5, 1.15), (0.55, 0.55, 0.5), M('plant', '4a9a52', rough=0.95), root)
    return root

# ---------------- 車 (car-sedan / car-taxi / car-van, 取代盒子車) ----------------
# 尺寸對齊盒子車: 寬1.9 高~2.0 長4.6 (van 長5.2 高2.6), 正面 -Y, 地面 z=0。
# 材質只用六槽: paint(白底, runtime instance color 改色; taxi 黃) / glass /
# tire / lightF / lightR / trim。輪子獨立節點 wheelFL/FR/RL/RR (左=-X, 同貓腿
# 約定; 前=-Y), 原點在輪軸心, runtime 繞 X 軸轉。靜態件依材質合併成少數 mesh
# 方便 runtime instancing, 所以 export 用 meshopt 模式 (optimize 會 flatten
# 掉 wheel 節點名)。
def car_mats(paint_hex):
    return {
        'paint': M('paint', paint_hex, rough=0.32, metal=0.15),
        'glass': M('glass', '1d2b3a', rough=0.14, metal=0.25),
        'tire': M('tire', '17181c', rough=0.95),
        'lightF': M('lightF', 'fff3c4', rough=0.35, emit=srgb('ffe9a8'), emit_s=2.0),
        'lightR': M('lightR', 'ff3b30', rough=0.35, emit=srgb('ff2015'), emit_s=1.6),
        'trim': M('trim', '40454e', rough=0.55, metal=0.45),
    }

def loft(name, stations, material, parent, chamfer=0.14):
    """縱向 loft: stations = [(y, 半寬, z底, z頂)], 剖面八角(切角矩形),
    站點間斜面自然形成引擎蓋/擋風玻璃/後廂坡度。"""
    rings = []
    for y, hw, zb, zt in stations:
        c = min(chamfer, hw * 0.45, (zt - zb) * 0.45)
        rings.append([(-hw + c, y, zb), (hw - c, y, zb), (hw, y, zb + c),
                      (hw, y, zt - c), (hw - c, y, zt), (-hw + c, y, zt),
                      (-hw, y, zt - c), (-hw, y, zb + c)])
    verts = [v for ring in rings for v in ring]
    faces = []
    n = 8
    for i in range(len(rings) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(reversed(range(n))))                       # 前蓋
    base = (len(rings) - 1) * n
    faces.append(tuple(base + j for j in range(n)))                # 後蓋
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    finish(o, material, parent, smooth=True, bevel=0.035)
    o.modifiers['bev'].limit_method = 'ANGLE'
    o.modifiers['bev'].angle_limit = 0.65
    return o

def arch(name, x, y, z, material, parent, r_in=0.47, r_out=0.58):
    """輪拱飾條: Y-Z 平面半環帶, 厚度沿 X。"""
    seg = 9; thick = 0.07; verts = []; faces = []
    for i in range(seg + 1):
        a = math.pi * i / seg            # 0=後, pi=前 (繞過頂部)
        cy, cz = math.cos(a), math.sin(a)
        for dx, r in ((-thick/2, r_in), (thick/2, r_in), (thick/2, r_out), (-thick/2, r_out)):
            verts.append((x + dx, y + cy * r, z + cz * r))
    for i in range(seg):
        for j in range(4):
            a, b = i * 4 + j, i * 4 + (j + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    faces.append((3, 2, 1, 0))
    e = seg * 4; faces.append((e, e + 1, e + 2, e + 3))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return finish(o, material, parent, smooth=True)

def wheel(name, x, y, r, mats, parent):
    """獨立節點: 空物件在軸心 + tire/trim/lightF 子 mesh (合併後)。"""
    w = empty(name, (x, y, r), parent)
    cyl(name + '-tire', (x, y, r), r, 0.28, mats['tire'], w, rot=(0, math.pi/2, 0), verts=18)
    torus(name + '-shoulder', (x, y, r), r - 0.045, 0.055, mats['tire'], w, rot=(0, math.pi/2, 0))
    cyl(name + '-rim', (x, y, r), r * 0.6, 0.29, mats['trim'], w, rot=(0, math.pi/2, 0), verts=14)
    for i in range(5):                   # 輪圈孔 (轉動看得出來)
        a = i * 2 * math.pi / 5
        cyl(name + '-hole', (x, y + math.cos(a) * r * 0.36, r + math.sin(a) * r * 0.36),
            r * 0.14, 0.30, mats['tire'], w, rot=(0, math.pi/2, 0), verts=8)
    cyl(name + '-hub', (x, y, r), r * 0.19, 0.31, mats['lightF'], w, rot=(0, math.pi/2, 0), verts=10)
    return w

def wheel_well(x, y, r, mats, parent):
    """假輪拱: 車側深色圓盤 + 拱飾條 (車身沒真挖洞, 輪子外凸讀作拱內)。"""
    s = 1 if x > 0 else -1
    cyl('well', (s * 0.925, y, r + 0.08), r + 0.08, 0.05, mats['tire'], parent,  # 底緣切齊地面
        rot=(0, math.pi/2, 0), verts=18)
    arch('arch', s * 0.95, y, r, mats['trim'], parent, r + 0.05, r + 0.16)

def join_by_material(objs, prefix):
    """把 objs 依材質名合併; 先套用各自 modifier, 免得 join 後用 active 的。"""
    groups = {}
    for o in objs:
        if o.type != 'MESH': continue
        key = o.data.materials[0].name if o.data.materials else 'none'
        groups.setdefault(key, []).append(o)
    for key, group in groups.items():
        for o in group:
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for mod in list(o.modifiers):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.select_all(action='DESELECT')
        for o in group: o.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        if len(group) > 1: bpy.ops.object.join()
        group[0].name = f'{prefix}-{key}'

def finish_car(root, wheels):
    join_by_material([o for o in root.children], 'body')
    for w in wheels:
        join_by_material(list(w.children), w.name)
    return root

def car_common(mats, root, front_y, rear_y, wheel_r, lamp_z, tail_z, nose_y, tail_y, mirror_y, mirror_z):
    """兩款共用: 輪子/輪拱/燈/保險桿/車牌/後視鏡/門把/側裙。front_y<0。"""
    wheels = []
    for nm, x, y in (('wheelFL', -0.82, front_y), ('wheelFR', 0.82, front_y),
                     ('wheelRL', -0.82, rear_y), ('wheelRR', 0.82, rear_y)):
        wheel_well(x, y, wheel_r, mats, root)
        wheels.append(wheel(nm, x, y, wheel_r, mats, root))
    for s in (-1, 1):
        box('headlight', (s * 0.56, nose_y + 0.02, lamp_z), (0.48, 0.1, 0.2),
            mats['lightF'], root, rot=(0.18, 0, s * -0.08), bevel=0.05)
        box('taillight', (s * 0.58, tail_y - 0.02, tail_z), (0.54, 0.1, 0.18),
            mats['lightR'], root, rot=(-0.12, 0, s * 0.1), bevel=0.05)
        # 後視鏡: 臂 + 殼 + 鏡面(glass)
        box('mirror-arm', (s * 0.93, mirror_y, mirror_z - 0.04), (0.26, 0.05, 0.05),
            mats['trim'], root, bevel=0.02)
        box('mirror', (s * 1.04, mirror_y, mirror_z), (0.1, 0.24, 0.17),
            mats['paint'], root, bevel=0.04)
        box('mirror-glass', (s * 1.04, mirror_y + 0.13, mirror_z), (0.08, 0.02, 0.13),
            mats['glass'], root, bevel=0.01)
    # 保險桿 + 水箱罩 + 車牌 + 排氣管
    box('bumperF', (0, nose_y + 0.04, 0.42), (1.86, 0.14, 0.34), mats['trim'], root, bevel=0.07)
    box('bumperR', (0, tail_y - 0.04, 0.44), (1.86, 0.14, 0.36), mats['trim'], root, bevel=0.07)
    box('grille', (0, nose_y + 0.02, lamp_z - 0.02), (0.6, 0.08, 0.24), mats['trim'], root, bevel=0.04)
    for y, z in ((nose_y - 0.02, 0.44), (tail_y + 0.02, 0.52)):
        box('plate-frame', (0, y, z), (0.56, 0.04, 0.3), mats['trim'], root, bevel=0.02)
        box('plate', (0, y + (0.025 if y > 0 else -0.025), z), (0.5, 0.02, 0.24),
            mats['lightF'], root, bevel=0.01)
    cyl('exhaust', (0.62, tail_y - 0.04, 0.3), 0.055, 0.18, mats['trim'], root,
        rot=(math.pi/2, 0, 0), verts=14)
    return wheels

def build_sedan(taxi=False):
    reset()
    mats = car_mats('f5b301' if taxi else 'ffffff')
    name = 'car-taxi' if taxi else 'car-sedan'
    root = empty(name, (0, 0, 0))
    # 下車身 loft: 鼻尖->引擎蓋->腰線->後廂 (y -2.26..2.26, 寬1.9)
    loft('lower', [(-2.26, 0.76, 0.34, 0.70), (-2.14, 0.92, 0.25, 0.88),
                   (-1.85, 0.95, 0.22, 0.98), (-1.15, 0.95, 0.22, 1.04),
                   (-0.8, 0.94, 0.22, 1.06), (0.3, 0.95, 0.22, 1.06),
                   (1.25, 0.95, 0.22, 1.08), (1.85, 0.94, 0.24, 1.13),
                   (2.14, 0.92, 0.26, 1.08), (2.26, 0.78, 0.36, 0.90)],
         mats['paint'], root)
    # 玻璃艙 loft: 擋風玻璃斜面->車頂->後窗斜面 (頂1.94)
    loft('cabin', [(-0.98, 0.79, 1.0, 1.14), (-0.58, 0.82, 1.0, 1.66),
                   (-0.26, 0.80, 1.0, 1.92), (0.72, 0.80, 1.0, 1.94),
                   (1.04, 0.82, 1.0, 1.70), (1.46, 0.79, 1.0, 1.14)],
         mats['glass'], root, chamfer=0.16)
    # 車頂漆面 + A/B/C 柱
    loft('roof', [(-0.34, 0.62, 1.86, 1.93), (-0.2, 0.73, 1.86, 1.97),
                   (0.66, 0.73, 1.86, 1.97), (0.8, 0.62, 1.86, 1.93)],
         mats['paint'], root, chamfer=0.07)
    for s in (-1, 1):
        box('pillarA', (s * 0.78, -0.62, 1.48), (0.07, 0.13, 0.88), mats['paint'], root,
            rot=(-0.72, 0, 0), bevel=0.03)
        box('pillarB', (s * 0.825, 0.22, 1.46), (0.05, 0.1, 0.92), mats['trim'], root, bevel=0.02)
        box('pillarC', (s * 0.78, 1.14, 1.44), (0.08, 0.28, 0.86), mats['paint'], root,
            rot=(0.62, 0, 0), bevel=0.04)
        # 門把 + 側腰線 + 側裙
        for hy in (-0.08, 0.82):
            box('handle', (s * 0.955, hy, 0.97), (0.03, 0.26, 0.05), mats['trim'], root, bevel=0.015)
        box('crease', (s * 0.952, 0.05, 0.7), (0.02, 2.7, 0.05), mats['trim'], root, bevel=0.01)
        box('skirt', (s * 0.93, 0, 0.27), (0.07, 2.1, 0.16), mats['trim'], root, bevel=0.03)
    # 雨刷 + 天線
    for s in (-1, 1):
        box('wiper', (s * 0.36, -0.86, 1.2), (0.62, 0.035, 0.03), mats['trim'], root,
            rot=(0.72, 0, s * 0.1), bevel=0.01)
    cyl('antenna', (0.55, 1.72, 1.32), 0.018, 0.42, mats['trim'], root, rot=(0.35, 0, 0), verts=8)
    wheels = car_common(mats, root, -1.55, 1.55, 0.42, 0.8, 0.94, -2.26, 2.26, -0.88, 1.34)
    if taxi:
        # 車頂燈箱 + TAXI 字 + 棋盤格側條
        box('taxi-sign-base', (0, 0.23, 2.02), (0.78, 0.34, 0.07), mats['trim'], root, bevel=0.03)
        box('taxi-sign', (0, 0.23, 2.17), (0.84, 0.3, 0.26), mats['lightF'], root, bevel=0.06)
        text_mesh('taxi-textF', 'TAXI', (0, 0.045, 2.17), 0.3, mats['trim'], root, extrude=0.015)
        text_mesh('taxi-textR', 'TAXI', (0, 0.415, 2.17), 0.3, mats['trim'], root,
                  rot=(math.pi/2, 0, math.pi), extrude=0.015)
        for s in (-1, 1):
            for i in range(15):
                box('checker', (s * 0.956, -1.19 + i * 0.17, 0.56), (0.02, 0.16, 0.16),
                    mats['trim'] if i % 2 == 0 else mats['lightF'], root, bevel=0.0)
    return finish_car(root, wheels), mats

def build_van():
    reset()
    mats = car_mats('ffffff')
    root = empty('car-van', (0, 0, 0))
    # 一體 loft: 短鼻->擋風斜面->高貨廂->尾門 (y -2.58..2.58, 高2.56, 寬1.9)
    loft('body-main', [(-2.58, 0.78, 0.36, 0.76), (-2.44, 0.93, 0.26, 0.96),
                       (-2.14, 0.95, 0.24, 1.14), (-1.86, 0.94, 0.24, 1.62),
                       (-1.56, 0.92, 0.24, 2.26), (-1.24, 0.94, 0.24, 2.52),
                       (0.6, 0.95, 0.24, 2.56), (2.3, 0.95, 0.24, 2.56),
                       (2.54, 0.92, 0.28, 2.46), (2.58, 0.82, 0.38, 2.26)],
         mats['paint'], root, chamfer=0.13)
    # 擋風玻璃 (貼斜面) + 前側窗
    box('windshield', (0, -1.86, 1.72), (1.58, 0.05, 1.28), mats['glass'], root,
        rot=(-0.62, 0, 0), bevel=0.03)
    for s in (-1, 1):
        box('side-window', (s * 0.945, -1.76, 1.9), (0.04, 0.86, 0.64), mats['glass'],
            root, bevel=0.08)
        box('window-frame', (s * 0.94, -1.76, 1.54), (0.04, 0.92, 0.07), mats['trim'],
            root, bevel=0.02)
        # 貨廂側板框線 + 滑門軌道 (右側) + 門把
        for z in (1.02, 2.32):
            box('panel-line', (s * 0.953, 0.85, z), (0.02, 3.1, 0.045), mats['trim'], root, bevel=0.01)
        for y in (-0.68, 2.38):
            box('panel-line', (s * 0.953, y, 1.67), (0.02, 0.045, 1.3), mats['trim'], root, bevel=0.01)
        box('skirt', (s * 0.93, 0.1, 0.28), (0.07, 2.4, 0.17), mats['trim'], root, bevel=0.03)
        box('handle', (s * 0.955, -1.18, 1.32), (0.03, 0.26, 0.05), mats['trim'], root, bevel=0.015)
    box('sliding-rail', (0.955, 0.55, 1.42), (0.025, 2.5, 0.06), mats['trim'], root, bevel=0.01)
    # 車頂肋條
    for x in (-0.55, 0, 0.55):
        box('roof-rib', (x, 0.9, 2.565), (0.09, 3.0, 0.03), mats['trim'], root, bevel=0.015)
    # 尾門: 雙窗 + 中縫 + 把手
    for s in (-1, 1):
        box('rear-window', (s * 0.44, 2.575, 1.98), (0.72, 0.04, 0.62), mats['glass'],
            root, bevel=0.05)
        box('rear-handle', (s * 0.14, 2.585, 1.3), (0.2, 0.03, 0.06), mats['trim'], root, bevel=0.02)
    box('rear-seam', (0, 2.58, 1.42), (0.045, 0.03, 2.1), mats['trim'], root, bevel=0.01)
    wheels = car_common(mats, root, -1.78, 1.78, 0.44, 0.84, 1.0, -2.58, 2.58, -2.2, 1.84)
    # van 尾燈改直式 (car_common 的橫燈保留在低位, 再加直條)
    for s in (-1, 1):
        box('taillight-v', (s * 0.84, 2.56, 1.28), (0.16, 0.06, 0.78), mats['lightR'],
            root, bevel=0.04)
    return finish_car(root, wheels), mats

def car_job():
    os.makedirs(os.path.join(QA, 'env'), exist_ok=True)
    for build, name, tint, cam, tgt in (
            (lambda: build_sedan(False), 'car-sedan', '2e7a9e', (5.4, -6.8, 3.1), (0, 0, 0.9)),
            (lambda: build_sedan(True), 'car-taxi', None, (5.4, -6.8, 3.1), (0, 0, 0.95)),
            (build_van, 'car-van', 'c95a3a', (6.2, -7.6, 3.8), (0, 0, 1.15))):
        root, mats = build()
        export(name, 'car')              # 不 flatten/join, 保 wheel 節點
        if tint:  # 預覽上色 (匯出後改, GLB 內 paint 仍白底供 runtime 改色)
            mats['paint'].node_tree.nodes['Principled BSDF'].inputs[
                'Base Color'].default_value = (*srgb(tint), 1)
        box('preview-ground', (0, 0, -0.06), (26, 26, 0.1),
            M('preview-ground', '3d4356', rough=0.95), bevel=0)
        render_preview(f'env/preview-{name}', cam, tgt)

# ---------------- Key art (匯入已產 GLB 組景渲染) ----------------
def import_glb(name, loc, rot_z=0, scale=1.0):
    # Blender importer 不吃 meshopt: 先用 gltf-transform 解壓到 /tmp 再匯入
    raw = f'/tmp/ka-{name}.glb'
    subprocess.run(['npx', '-y', '@gltf-transform/cli', 'copy',
                    os.path.join(OUT, name + '.glb'), raw],
                   capture_output=True, text=True)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=raw)
    new = [o for o in bpy.data.objects if o not in before]
    root = empty('ka-' + name, loc)
    root.rotation_euler = (0, 0, rot_z); root.scale = (scale,)*3
    for o in new:
        if o.parent is None:
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True); root.select_set(True)
            bpy.context.view_layer.objects.active = root
            bpy.ops.object.parent_set(type='OBJECT', keep_transform=True)
    return root

def build_keyart():
    reset()
    ground = M('ka-ground', '4a4258', rough=0.95)
    box('ground', (0, 0, -0.05), (40, 30, 0.1), ground, bevel=0)
    import_glb('shopfront', (0, 4.5, 0), rot_z=0.06, scale=1.15)
    import_glb('stall-red', (-6.2, -2.4, 0), rot_z=0.45, scale=1.1)
    import_glb('scooter-teal', (5.4, -4.2, 0), rot_z=-0.75, scale=1.3)
    cat = import_glb('jumi-cat', (0.2, -4.6, 0), rot_z=0.5, scale=0.8)
    for i, (x, y, s) in enumerate(((-2.2, -2.6, 2.2), (-1.4, -3.0, 1.7), (2.6, -2.8, 1.9),
                                    (3.3, -2.2, 1.4), (-2.9, -1.9, 1.3))):
        import_glb('can', (x, y, 0), rot_z=i * 0.8, scale=s)
    # 串燈
    glow = M('ka-glow', 'ffd9a0', rough=0.5, emit=srgb('ffb85a'), emit_s=3.0)
    for i in range(17):
        x = -8 + i
        sphere('ka-bulb', (x, 1.2, 5.6 - abs(i - 8) * 0.09), (0.09,)*3, glow, seg=12)
    render_preview('keyart', (11, -21, 6.0), (0, 0.2, 2.2),
                   res=(1600, 1100), sun_rot=(1.05, 0.15, 0.75), bg='35284a')

JOBS = {
    'cat': cat_job,
    'catviews': cat_views,
    'can': lambda: (build_can(), export('can'),
                    render_preview('preview-can', (1.6, -2.2, 1.3), (0, 0, 0.42))),
    'stall': lambda: [x for hexv, nm in (('c93a3a', 'stall-red'), ('e8a83a', 'stall-yellow'),
                                         ('3f8f86', 'stall-teal'))
                      for x in (build_stall(hexv, nm), export(nm))] +
                     [render_preview('preview-stall', (4.6, -6.4, 3.2), (0, 0, 1.2))],
    'scooter': lambda: [x for hexv, nm in (('c93a3a', 'scooter-red'), ('3f8f86', 'scooter-teal'),
                                           ('f2e3c8', 'scooter-cream'))
                        for x in (build_scooter(hexv, nm), export(nm))] +
                       [render_preview('preview-scooter', (3.2, -4.4, 2.2), (0, 0, 0.85))],
    'shop': lambda: (build_shop(), export('shopfront'),
                     render_preview('preview-shop', (8.5, -13, 5.5), (0, 0, 3.0))),
    'car': car_job,
    'keyart': build_keyart,
}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['all']
    todo = list(JOBS) if args == ['all'] else args
    for job in todo:
        print('=== JOB', job)
        JOBS[job]()
    print('DONE', todo)
