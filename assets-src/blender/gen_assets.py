#!/usr/bin/env python3
"""焗米 Blender 資產工廠 (2026-12-27)。
bpy headless 建模 -> GLB 到 city3d/props/，可重跑批量產道具。
跑法: ~/workspace/tools/blender/blender-4.5.3-linux-x64/blender -b --factory-startup \
        --python assets-src/blender/gen_assets.py -- [cat|can|stall|scooter|shop|keyart|all]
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
        mod = obj.modifiers.new('bev', 'BEVEL'); mod.width = bevel; mod.segments = 2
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
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=8,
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
    reset()
    orange = M('cat-orange', 'f2994a', rough=0.92)
    dark = M('cat-dark', 'd97a2e', rough=0.92)
    cream = M('cat-cream', 'fff4e2', rough=0.92)
    pink = M('cat-pink', 'ff9db0', rough=0.7)
    eye_fog = M('eye-fog', 'dcecf4', rough=0.25, emit=srgb('9fc4d8'), emit_s=0.55)
    eye_teal = M('eye-teal', '7ab8c9', rough=0.3, emit=srgb('4a7a8e'), emit_s=0.3)
    fog_white = M('fog-white', 'f2f8fc', rough=0.4, emit=srgb('dfeef8'), emit_s=0.4)
    whisker = M('whisker', 'fffaf0', rough=0.5)
    root = empty('jumi-cat', (0, 0, 0))
    # 身體: 圓潤橢球 + 白肚 + 胸毛 + 背紋環 + 側斑
    sphere('body', (0, 0.1, 1.55), (0.95, 1.5, 0.9), orange, root)
    sphere('belly', (0, -0.35, 1.12), (0.76, 1.2, 0.72), cream, root)
    sphere('chest', (0, -1.15, 1.75), (0.62, 0.55, 0.72), cream, root)
    sphere('rump', (0, 1.25, 1.7), (0.88, 0.8, 0.85), orange, root)
    for i, y in enumerate((-0.55, 0.05, 0.65)):
        torus(f'stripe{i}', (0, y, 1.58), 0.86, 0.055, dark, root,
              rot=(math.pi/2, 0, 0), scale=(1.02, 0.95, 1))
    for s in (-1, 1):
        sphere(f'flank{s}', (s*0.9, 0.55, 1.7), (0.12, 0.45, 0.34), dark, root)
    # 背毛刺 (蓄力炸毛, runtime scale 控制)
    for i in range(7):
        sp = cone(f'spike{i}', (0, -1.05 + i*0.42, 2.42 - abs(i-3)*0.1),
                  0.3, 0.02, 1.15, dark, root, rot=(0.45, 0, 0), verts=10)
        sp.scale = (0.001, 0.001, 0.001)
    # 頭 (歪頭由 runtime rotation.z, 模型保持正)
    head = empty('head', (0, -1.85, 2.35), root)
    H = lambda x, y, z: (x, -1.85 + y, 2.35 + z)
    sphere('skull', H(0, 0, 0), (0.95, 0.88, 0.92), orange, head)
    sphere('cheekL', H(-0.55, -0.5, -0.38), (0.48, 0.45, 0.42), cream, head)
    sphere('cheekR', H(0.55, -0.5, -0.38), (0.48, 0.45, 0.42), cream, head)
    sphere('muzzle', H(0, -0.72, -0.32), (0.55, 0.42, 0.4), cream, head)
    sphere('forehead-patch', H(0.28, -0.62, 0.52), (0.34, 0.22, 0.3), cream, head)
    cone('nose', H(0, -1.08, -0.14), 0.17, 0.05, 0.22, pink, head,
         rot=(-math.pi/2, 0, 0), verts=12, scale=(1.25, 1, 0.8))
    torus('mouth', H(0, -1.02, -0.42), 0.16, 0.03, M('mouth', '8a4a3a', rough=0.8),
          head, rot=(0.5, 0, 0), scale=(1.3, 1, 0.7))
    # 霧眼: 左眼霧重、右眼霧輕, 永遠不修好
    sphere('eyeL', H(-0.37, -0.78, 0.2), (0.22, 0.16, 0.24), eye_fog, head)
    sphere('eyeR', H(0.37, -0.78, 0.2), (0.22, 0.16, 0.24), eye_teal, head)
    sphere('fogR', H(0.37, -0.92, 0.3), (0.13, 0.07, 0.13), fog_white, head)
    for s in (-1, 1):  # 睡眼皮 + 眉紋
        sphere(f'lid{s}', H(s*0.37, -0.78, 0.42), (0.26, 0.12, 0.1), orange, head)
        box(f'brow{s}', H(s*0.4, -0.82, 0.58), (0.3, 0.06, 0.07), dark, head,
            rot=(0, s*0.25, s*-0.2), bevel=0.03)
    for s, nm in ((-1, 'earL'), (1, 'earR')):
        ear = empty(nm, H(s*0.55, 0.05, 0.8), head)
        cone(nm+'-outer', H(s*0.58, 0.05, 1.18), 0.46, 0.06, 0.82, orange, ear,
             rot=(0, s*-0.16, 0), verts=18, scale=(1, 0.55, 1))
        cone(nm+'-inner', H(s*0.57, -0.16, 1.12), 0.27, 0.04, 0.55, pink, ear,
             rot=(0, s*-0.16, 0), verts=14, scale=(1, 0.4, 1))
        for w in range(3):
            cyl(f'whisker{s}{w}', H(s*1.05, -0.75, -0.28 + w*0.15), 0.016, 1.3,
                whisker, head, rot=(0, math.pi/2 + s*(0.1 - w*0.12), s*0.3), verts=6)
    # 腿: leg0..3 = 左前/右前/左後/右後 (three z 正=前 -> Blender y 負=前)
    for i, (lx, ly) in enumerate(((-0.55, -1.0), (0.55, -1.0), (-0.58, 1.05), (0.58, 1.05))):
        leg = empty(f'leg{i}', (lx, ly, 1.25), root)
        sphere(f'leg{i}-upper', (lx, ly, 0.78), (0.32, 0.36, 0.62), orange, leg)
        if i >= 2:  # 後腿大腿肉
            sphere(f'leg{i}-thigh', (lx*1.15, ly + 0.1, 1.15), (0.4, 0.55, 0.6), orange, leg)
        sphere(f'leg{i}-sock', (lx, ly - 0.02, 0.34), (0.27, 0.3, 0.34), cream, leg)
        sphere(f'leg{i}-paw', (lx, ly - 0.14, 0.14), (0.34, 0.44, 0.2), cream, leg)
        for t in (-1, 0, 1):
            sphere(f'leg{i}-toe{t}', (lx + t*0.17, ly - 0.5, 0.1), (0.09, 0.12, 0.09), pink, leg)
    # 尾巴四節鏈
    parent = root; pos = (0, 1.8, 1.95)
    for i in range(4):
        seg = empty(f'tail{i}', pos, parent)
        r = 0.3 - i*0.035
        m = sphere(f'tail{i}-mesh', (pos[0], pos[1] + 0.18, pos[2] + 0.34),
                   (r, r, 0.48), cream if i == 3 else orange, seg)
        if i in (1, 2):
            torus(f'tail{i}-ring', (pos[0], pos[1] + 0.2, pos[2] + 0.42), r + 0.01, 0.05,
                  dark, seg, rot=(0.5, 0, 0))
        parent = seg; pos = (pos[0], pos[1] + 0.34, pos[2] + 0.62)
    return root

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
    'cat': lambda: (build_cat(), export('jumi-cat', 'meshopt'),
                    render_preview('preview-cat', (5.5, -7.5, 3.6), (0, 0, 1.7))),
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
    'keyart': build_keyart,
}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['all']
    todo = list(JOBS) if args == ['all'] else args
    for job in todo:
        print('=== JOB', job)
        JOBS[job]()
    print('DONE', todo)
