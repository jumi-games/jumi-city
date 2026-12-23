#!/usr/bin/env python3
"""焗米貓城 sculta 道具量產（2026-12-23）。

sculta（wrong-nebula/sculta, GPL-3.0）只當外部製作工具：本腳本產生
.sculta 源腳本並呼叫 CLI 匯出 GLB，資產歸焗米用；引擎不進遊戲 runtime。
只從 npm `sculta-3d` 或 GitHub Releases 取得（sculta.cc 是假冒站）。

用法: SCULTA=/path/to/sculta python3 gen_props.py [--render]
產出: 本目錄 *.sculta（源）+ ../../city3d/props/*.glb（live 資產）
座標: 公尺、Z-up、正面朝 -Y（與夜市攤位原型一致）。
"""
import os, subprocess, sys, pathlib

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent.parent / "city3d" / "props"
SCULTA = os.environ.get("SCULTA", "sculta")
RENDER = "--render" in sys.argv

def C(r, g, b): return f"({r},{g},{b})"
WOOD = C(0.55, 0.32, 0.16); DARKWOOD = C(0.35, 0.20, 0.10)
CREAM = C(0.98, 0.88, 0.62); STEEL = C(0.45, 0.48, 0.55)
BLACK = C(0.13, 0.13, 0.16); WHITE = C(0.94, 0.94, 0.92)
STONE = C(0.55, 0.56, 0.60); RED = C(0.78, 0.20, 0.14)
GOLD = C(0.92, 0.68, 0.20)

class P:
    def __init__(self): self.lines = []; self.n = 0
    def add(self, expr, name, color, rough=0.8, metal=0.0, emis=None):
        self.n += 1
        m = f'mat("{name}", color={color}, roughness={rough}'
        if metal: m += f", metallic={metal}"
        if emis: m += f", emissive={emis}"
        self.lines.append(f"p{self.n} = {expr} | {m})")
    def box(self, sx, sy, sz, x, y, z, name, color, **kw):
        rot = kw.pop("rot", None)
        r = f", rot={rot}" if rot else ""
        self.add(f"box({sx},{sy},{sz}, at=({x},{y},{z}){r})", name, color, **kw)
    def cyl(self, r, h, x, y, z, name, color, segs=12, **kw):
        rot = kw.pop("rot", None)
        rr = f", rot={rot}" if rot else ""
        self.add(f"cyl({r},{h}, segs={segs}, at=({x},{y},{z}){rr})", name, color, **kw)
    def sph(self, r, x, y, z, name, color, squash=1.0, **kw):
        self.add(f"sphere({r}, segs=12) | scale(1,1,{squash}) | move({x},{y},{z})",
                 name, color, **kw)
    def cone(self, r0, r1, h, x, y, z, name, color, segs=14, **kw):
        rot = kw.pop("rot", None)
        rr = f", rot={rot}" if rot else ""
        self.add(f"cone(r0={r0}, r1={r1}, h={h}, segs={segs}, at=({x},{y},{z}){rr})",
                 name, color, **kw)
    def text(self): return "\n".join(self.lines) + "\n"

def lantern(p, x, y, z, r=0.17, color=C(1.0, 0.48, 0.10)):
    p.sph(r, x, y, z, "lantern", color, squash=0.82, rough=0.4,
          emis=C(0.65, 0.24, 0.02))
    p.cyl(0.012, 0.3, x, y, z + r * 0.82 + 0.15, "string", BLACK, segs=6)

def stall(roof, sign_e):
    p = P()
    p.box(2.4, 0.9, 1.0, 0, 0, 0.5, "counter", WOOD, rough=0.85)
    p.box(2.6, 1.05, 0.08, 0, 0, 1.04, "counter_top", C(0.78, 0.55, 0.30), rough=0.7)
    for x in (-1.15, 1.15):
        for y in (-0.5, 0.5):
            p.cyl(0.05, 2.4, x, y, 1.2, "post", DARKWOOD, segs=10)
    p.box(2.9, 1.5, 0.08, 0, 0, 2.45, "roof", roof, rough=0.6, rot=(8, 0, 0))
    p.box(2.9, 0.06, 0.3, 0, -0.72, 2.32, "valance", roof, rough=0.65)
    p.box(1.8, 0.06, 0.42, 0, -0.62, 2.02, "sign", CREAM, rough=0.5, emis=sign_e)
    for x in (-0.85, 0, 0.85): lantern(p, x, -0.62, 1.66)
    # 食物堆 + 蒸籠 + 罐頭:攤位在賣什麼一眼懂
    for i, (x, col) in enumerate([(-0.8, C(0.95, 0.6, 0.15)), (-0.35, C(0.4, 0.75, 0.3)),
                                  (0.55, C(0.9, 0.3, 0.2))]):
        p.sph(0.24, x, 0.12, 1.18, "food", col, squash=0.55, rough=0.7)
    for k in range(3):
        p.cyl(0.26, 0.13, 0.95, 0.05, 1.15 + k * 0.14, "steamer", C(0.82, 0.68, 0.45), segs=16)
    for x in (-0.55, -0.3):
        p.cyl(0.09, 0.24, x, -0.28, 1.2, "can", C(0.88, 0.4, 0.12), segs=14, metal=0.5, rough=0.35)
    p.box(0.55, 0.55, 0.45, -1.55, 0.1, 0.225, "crate", C(0.45, 0.62, 0.30), rough=0.9)
    p.box(0.55, 0.55, 0.45, 1.55, 0.1, 0.225, "crate", C(0.30, 0.50, 0.72), rough=0.9, rot=(0, 0, 18))
    for x in (-0.6, 0.6):
        p.cyl(0.22, 0.08, x, -1.05, 0.48, "stool", C(0.85, 0.25, 0.20), segs=14, rough=0.55)
        p.cyl(0.04, 0.44, x, -1.05, 0.22, "stool_leg", STEEL, segs=8, metal=0.6, rough=0.4)
    p.box(0.5, 0.04, 0.7, -1.35, -0.75, 0.62, "menu", CREAM, rough=0.6, rot=(0, 0, -12))
    return p

def lantern_arch():
    p = P()
    for x in (-3.0, 3.0):
        p.box(0.9, 0.9, 0.7, x, 0, 0.35, "base", STONE, rough=0.95)
        p.cyl(0.32, 4.4, x, 0, 2.9, "pillar", RED, segs=16, rough=0.55)
        p.cyl(0.42, 0.3, x, 0, 5.15, "capital", GOLD, segs=16, rough=0.4, metal=0.4)
    p.box(7.6, 0.55, 0.6, 0, 0, 4.55, "beam_low", C(0.55, 0.16, 0.12), rough=0.6)
    p.box(6.4, 0.5, 0.55, 0, 0, 5.45, "beam_top", C(0.55, 0.16, 0.12), rough=0.6)
    # 翹角屋簷:三段斜板
    p.box(4.6, 1.5, 0.18, 0, 0, 5.95, "roof_mid", C(0.16, 0.42, 0.40), rough=0.7)
    p.box(2.2, 1.5, 0.18, -3.2, 0, 6.12, "roof_l", C(0.16, 0.42, 0.40), rough=0.7, rot=(0, -14, 0))
    p.box(2.2, 1.5, 0.18, 3.2, 0, 6.12, "roof_r", C(0.16, 0.42, 0.40), rough=0.7, rot=(0, 14, 0))
    p.box(2.6, 0.1, 0.85, 0, -0.34, 5.0, "plaque", CREAM, rough=0.5, emis=C(0.35, 0.22, 0.05))
    for x in (-2.4, -1.2, 0, 1.2, 2.4):
        lantern(p, x, -0.1, 3.95, r=0.24)
    for x in (-3.0, 3.0):
        lantern(p, x, -0.55, 3.6, r=0.2, color=C(1.0, 0.75, 0.2))
    return p

def can_tower():
    p = P()
    def can(x, y, z, col, tilt=0):
        rot = (tilt, 0, 0) if tilt else None
        kw = {"rot": rot} if rot else {}
        p.cyl(0.42, 1.05, x, y, z, "can_body", C(0.86, 0.86, 0.88), segs=20, metal=0.7, rough=0.3, **kw)
        p.cyl(0.435, 0.5, x, y, z, "can_label", col, segs=20, metal=0.3, rough=0.4, **kw)
        p.cyl(0.36, 0.06, x, y, z + 0.55, "can_lid", STEEL, segs=20, metal=0.8, rough=0.25)
    cols = [C(0.9, 0.35, 0.1), C(0.15, 0.55, 0.75), C(0.95, 0.7, 0.12)]
    for i, x in enumerate((-0.95, 0, 0.95)): can(x, 0, 0.53, cols[i])
    for i, x in enumerate((-0.48, 0.48)): can(x, 0, 1.62, cols[(i + 1) % 3])
    can(0, 0, 2.71, cols[0])
    p.cyl(0.42, 1.05, 1.75, 0.3, 0.42, "can_fallen", C(0.86, 0.86, 0.88), segs=20,
          metal=0.7, rough=0.3, rot=(90, 0, 25))
    p.cyl(1.9, 0.18, 0, 0, 0.09, "plinth", STONE, segs=24, rough=0.95)
    return p

def vending():
    p = P()
    p.box(1.15, 0.75, 1.95, 0, 0, 0.98, "body", C(0.80, 0.16, 0.14), rough=0.45, metal=0.2)
    p.box(0.78, 0.06, 1.25, -0.12, -0.39, 1.28, "glass", C(0.75, 0.92, 1.0), rough=0.15,
          emis=C(0.30, 0.42, 0.48))
    drink = [C(0.95, 0.5, 0.1), C(0.2, 0.7, 0.9), C(0.4, 0.85, 0.35), C(0.95, 0.85, 0.2)]
    for row in range(3):
        for i in range(4):
            p.cyl(0.055, 0.17, -0.4 + i * 0.19, -0.43, 0.85 + row * 0.42,
                  "drink", drink[(row + i) % 4], segs=10, rough=0.35)
    p.box(0.2, 0.05, 0.5, 0.42, -0.39, 1.45, "panel", BLACK, rough=0.4)
    p.sph(0.045, 0.42, -0.43, 1.58, "button", C(0.3, 0.95, 0.4), emis=C(0.1, 0.5, 0.15))
    p.box(0.7, 0.05, 0.32, -0.1, -0.39, 0.38, "slot", BLACK, rough=0.5)
    p.box(1.15, 0.78, 0.22, 0, 0, 2.06, "top_sign", CREAM, rough=0.5, emis=C(0.4, 0.28, 0.08))
    return p

def scooter(body_col):
    p = P()
    for y in (-0.62, 0.62):  # 輪:軸向 X
        p.cyl(0.27, 0.13, 0, y, 0.27, "wheel", BLACK, segs=18, rough=0.9, rot=(0, 90, 0))
        p.cyl(0.11, 0.15, 0, y, 0.27, "hub", STEEL, segs=12, metal=0.6, rough=0.35, rot=(0, 90, 0))
    p.box(0.42, 0.85, 0.1, 0, -0.05, 0.34, "floor", BLACK, rough=0.8)
    p.box(0.5, 0.16, 0.85, 0, -0.55, 0.72, "shield", body_col, rough=0.35, rot=(-16, 0, 0))
    p.box(0.46, 0.75, 0.42, 0, 0.38, 0.62, "rear_body", body_col, rough=0.35)
    p.box(0.44, 0.78, 0.16, 0, 0.32, 0.92, "seat", C(0.2, 0.14, 0.12), rough=0.75)
    p.cyl(0.035, 0.55, 0, -0.62, 1.08, "column", STEEL, segs=10, metal=0.6, rough=0.35, rot=(14, 0, 0))
    p.cyl(0.03, 0.62, 0, -0.7, 1.32, "bar", STEEL, segs=10, metal=0.6, rough=0.35, rot=(0, 90, 0))
    for x in (-0.34, 0.34):
        p.cyl(0.015, 0.3, x * 0.8, -0.7, 1.48, "mirror_stalk", STEEL, segs=6, rot=(0, 18 if x > 0 else -18, 0))
        p.box(0.16, 0.04, 0.11, x, -0.7, 1.64, "mirror", BLACK, rough=0.3)
    p.sph(0.09, 0, -0.68, 1.18, "headlight", C(1.0, 0.95, 0.75), emis=C(0.55, 0.5, 0.3))
    p.box(0.5, 0.45, 0.45, 0, 0.85, 1.05, "delivery_box", C(0.95, 0.55, 0.1), rough=0.55)
    p.box(0.34, 0.05, 0.2, 0, 0.82, 0.55, "plate", WHITE, rough=0.5)
    p.cyl(0.025, 0.5, 0.24, 0.1, 0.2, "stand", STEEL, segs=8, rot=(0, -32, 0))
    return p

def bus_stop():
    p = P()
    for x in (-1.7, 1.7):
        p.cyl(0.06, 2.5, x, 0.45, 1.25, "post", STEEL, segs=12, metal=0.6, rough=0.35)
    for i, ang in enumerate((-24, -8, 8, 24)):  # 弧形雨棚四段
        import math
        y = 0.45 - math.sin(math.radians(ang + 90)) * 0 + (i - 1.5) * 0.42
        p.box(3.9, 0.48, 0.07, 0, y - 0.2, 2.62 - abs(i - 1.5) * 0.09,
              "canopy", C(0.18, 0.5, 0.55), rough=0.5, rot=(ang, 0, 0))
    for k in range(3):
        p.box(3.2, 0.16, 0.06, 0, 0.28 - k * 0.2, 0.62, "bench", WOOD, rough=0.8)
    for x in (-1.4, 1.4):
        p.box(0.12, 0.55, 0.6, x, 0.1, 0.3, "bench_leg", STEEL, rough=0.5, metal=0.4)
    p.box(1.1, 0.06, 1.6, 1.95, 0.2, 1.25, "ad_panel", CREAM, rough=0.5, emis=C(0.32, 0.24, 0.1))
    p.cyl(0.045, 3.1, -2.3, -0.2, 1.55, "sign_pole", STEEL, segs=10, metal=0.6, rough=0.35)
    p.cyl(0.42, 0.06, -2.3, -0.2, 3.05, "sign_disc", C(0.15, 0.45, 0.85), segs=20,
          rough=0.45, rot=(90, 0, 0), emis=C(0.04, 0.12, 0.3))
    return p

def bench_planter():
    p = P()
    for k in range(3):
        p.box(2.2, 0.17, 0.07, 0, -0.22 + k * 0.22, 0.55, "seat_slat", WOOD, rough=0.8)
    for k in range(2):
        p.box(2.2, 0.07, 0.2, 0, 0.34, 0.82 + k * 0.3, "back_slat", WOOD, rough=0.8, rot=(-10, 0, 0))
    for x in (-0.95, 0.95):
        p.box(0.1, 0.6, 0.55, x, 0, 0.28, "leg", C(0.2, 0.35, 0.3), rough=0.5, metal=0.4)
        p.box(0.1, 0.1, 0.75, x, 0.32, 0.85, "back_post", C(0.2, 0.35, 0.3), rough=0.5, metal=0.4, rot=(-10, 0, 0))
    p.box(1.1, 0.7, 0.55, 1.85, 0, 0.28, "planter", C(0.65, 0.4, 0.28), rough=0.9)
    for dx, dy, r in [(-0.3, 0, 0.34), (0.15, 0.12, 0.4), (0.35, -0.15, 0.3), (-0.05, -0.2, 0.28)]:
        p.sph(r, 1.85 + dx, dy, 0.72, "shrub", C(0.22, 0.55, 0.28), squash=0.8, rough=0.95)
    for dx, dy in [(-0.25, 0.2), (0.3, 0.05), (0.05, -0.28)]:
        p.sph(0.07, 1.85 + dx, dy, 0.95, "flower", C(0.95, 0.45, 0.6), rough=0.6)
    return p

def streetlamp():
    p = P()
    p.cyl(0.22, 0.5, 0, 0, 0.25, "base", C(0.2, 0.3, 0.32), segs=14, rough=0.6, metal=0.4)
    p.cyl(0.07, 4.6, 0, 0, 2.55, "pole", C(0.2, 0.3, 0.32), segs=12, rough=0.5, metal=0.5)
    for s in (-1, 1):
        p.cyl(0.045, 1.15, s * 0.52, 0, 4.82, "arm", C(0.2, 0.3, 0.32), segs=10,
              rough=0.5, metal=0.5, rot=(0, s * 78, 0))
        p.cone(0.3, 0.08, 0.28, s * 1.05, 0, 5.02, "shade", C(0.16, 0.42, 0.4), segs=16, rough=0.5)
        p.sph(0.17, s * 1.05, 0, 4.82, "globe", C(1.0, 0.88, 0.6), rough=0.3,
              emis=C(0.75, 0.58, 0.28))
    p.sph(0.1, 0, 0, 5.0, "finial", GOLD, rough=0.4, metal=0.5)
    return p

def shrine():
    p = P()
    p.box(2.2, 1.6, 0.35, 0, 0, 0.18, "base", STONE, rough=0.95)
    p.box(1.7, 1.2, 1.5, 0, 0.1, 1.1, "body", C(0.72, 0.3, 0.22), rough=0.8)
    p.box(0.9, 0.08, 1.05, 0, -0.52, 1.05, "doorway", C(0.25, 0.1, 0.08), rough=0.9)
    p.box(0.55, 0.06, 0.7, 0, -0.57, 1.0, "altar_glow", C(1.0, 0.8, 0.45), rough=0.5,
          emis=C(0.5, 0.32, 0.1))
    for x in (-0.72, 0.72):
        p.cyl(0.09, 1.7, x, -0.55, 1.2, "pillar", RED, segs=12, rough=0.55)
    p.box(2.5, 1.9, 0.16, 0, 0, 2.0, "eave", C(0.6, 0.2, 0.14), rough=0.7)
    p.cone(1.55, 0.25, 0.85, 0, 0, 2.5, "roof", C(0.85, 0.45, 0.15), segs=4, rough=0.7, rot=(0, 0, 45))
    p.sph(0.14, 0, 0, 3.05, "roof_orb", GOLD, rough=0.35, metal=0.5)
    for x in (-1.25, 1.25):
        p.cyl(0.05, 1.5, x, -0.7, 0.75, "lamp_post", STONE, segs=10, rough=0.9)
        p.box(0.34, 0.34, 0.4, x, -0.7, 1.65, "stone_lantern", CREAM, rough=0.6,
              emis=C(0.45, 0.3, 0.1))
        p.cone(0.34, 0.05, 0.3, x, -0.7, 2.0, "lamp_cap", STONE, segs=4, rough=0.9, rot=(0, 0, 45))
    p.box(1.3, 0.4, 0.55, 0, -0.95, 0.45, "offering_table", WOOD, rough=0.85)
    for x in (-0.35, 0, 0.35):
        p.cyl(0.08, 0.2, x, -0.95, 0.83, "offering_can", C(0.9, 0.4, 0.12), segs=12, metal=0.4, rough=0.4)
    return p

def claw_machine():
    p = P()
    p.box(1.05, 0.85, 1.85, 0, 0, 0.93, "cabinet", C(0.92, 0.45, 0.62), rough=0.45)
    p.box(0.9, 0.06, 0.95, 0, -0.44, 1.32, "glass", C(0.8, 0.93, 1.0), rough=0.15,
          emis=C(0.28, 0.38, 0.44))
    plush = [C(0.95, 0.6, 0.2), C(0.5, 0.8, 0.95), C(0.95, 0.85, 0.3),
             C(0.65, 0.9, 0.5), C(0.9, 0.5, 0.75), C(0.98, 0.75, 0.45)]
    spots = [(-0.3, 0.98), (0.05, 0.95), (0.32, 1.0), (-0.15, 1.22), (0.22, 1.24), (0.0, 1.45)]
    for (x, z), col in zip(spots, plush):
        p.sph(0.16, x, -0.46, z, "plush", col, squash=0.9, rough=0.9)
    p.cyl(0.025, 0.4, 0.18, -0.46, 1.68, "claw_arm", STEEL, segs=8, metal=0.7, rough=0.3)
    for a in (-30, 0, 30):
        p.cyl(0.018, 0.22, 0.18, -0.46, 1.42, "claw_finger", STEEL, segs=6,
              metal=0.7, rough=0.3, rot=(a, 0, 0))
    p.box(1.05, 0.3, 0.3, 0, -0.42, 0.62, "control_deck", C(0.85, 0.3, 0.48), rough=0.5, rot=(18, 0, 0))
    p.cyl(0.02, 0.16, -0.25, -0.55, 0.78, "stick", STEEL, segs=8, metal=0.6, rough=0.35)
    p.sph(0.055, -0.25, -0.55, 0.9, "stick_ball", RED, rough=0.35)
    p.sph(0.06, 0.15, -0.56, 0.74, "big_button", C(0.3, 0.95, 0.45), rough=0.35,
          emis=C(0.1, 0.5, 0.15))
    p.box(0.55, 0.05, 0.3, 0, -0.44, 0.28, "prize_slot", BLACK, rough=0.5)
    p.box(1.1, 0.88, 0.3, 0, 0, 2.0, "marquee", CREAM, rough=0.5, emis=C(0.45, 0.3, 0.12))
    return p

def crate_stack():
    p = P()
    cols = [C(0.45, 0.62, 0.3), C(0.3, 0.5, 0.72), C(0.85, 0.55, 0.2), C(0.6, 0.45, 0.3)]
    spots = [(-0.45, 0, 0.3, 0), (0.45, 0.05, 0.3, 8), (-0.4, -0.05, 0.92, -6),
             (0.42, 0, 0.92, 14), (0, 0, 1.54, 4)]
    for (x, y, z, ry), col in zip(spots, cols + cols[:1]):
        p.box(0.82, 0.82, 0.6, x, y, z, "crate", col, rough=0.9, rot=(0, 0, ry))
        p.box(0.86, 0.86, 0.08, x, y, z + 0.28, "crate_rim", col, rough=0.85, rot=(0, 0, ry))
    for x in (-0.2, 0.05, 0.3):
        p.cyl(0.09, 0.24, x, -0.15, 1.98, "can", C(0.9, 0.4, 0.12), segs=12, metal=0.4, rough=0.4)
    p.box(1.5, 1.1, 0.06, -0.9, 0.5, 0.55, "tarp", C(0.2, 0.45, 0.75), rough=0.85, rot=(0, 24, 10))
    return p

def mailbox_cone():
    p = P()
    p.box(0.62, 0.5, 1.05, 0, 0, 0.72, "mailbox", C(0.16, 0.55, 0.35), rough=0.5, metal=0.2)
    p.cyl(0.31, 0.5, 0, 0, 1.25, "mailbox_top", C(0.16, 0.55, 0.35), segs=16,
          rough=0.5, metal=0.2, rot=(90, 0, 0))
    p.box(0.44, 0.05, 0.09, 0, -0.26, 1.12, "mail_slot", BLACK, rough=0.5)
    p.box(0.4, 0.05, 0.3, 0, -0.26, 0.72, "mail_plate", CREAM, rough=0.55)
    for x in (-0.22, 0.22):
        p.box(0.09, 0.4, 0.22, x, 0, 0.11, "mail_leg", C(0.12, 0.4, 0.26), rough=0.6)
    for x, y in [(0.85, -0.3), (1.35, 0.25), (0.7, 0.55)]:
        p.cone(0.24, 0.05, 0.62, x, y, 0.36, "cone", C(0.95, 0.45, 0.08), segs=16, rough=0.6)
        p.cyl(0.155, 0.14, x, y, 0.38, "cone_band", WHITE, segs=16, rough=0.55)
        p.box(0.52, 0.52, 0.06, x, y, 0.03, "cone_base", C(0.85, 0.38, 0.06), rough=0.7)
    return p

PROPS = {
    "stall-red": stall(C(0.75, 0.18, 0.12), C(0.3, 0.18, 0.04)),
    "stall-teal": stall(C(0.12, 0.62, 0.55), C(0.05, 0.3, 0.26)),
    "stall-yellow": stall(C(0.95, 0.68, 0.12), C(0.4, 0.26, 0.03)),
    "lantern-arch": lantern_arch(),
    "can-tower": can_tower(),
    "vending": vending(),
    "scooter-red": scooter(C(0.8, 0.2, 0.18)),
    "scooter-teal": scooter(C(0.15, 0.6, 0.62)),
    "scooter-cream": scooter(C(0.94, 0.86, 0.7)),
    "bus-stop": bus_stop(),
    "bench-planter": bench_planter(),
    "streetlamp": streetlamp(),
    "shrine": shrine(),
    "claw-machine": claw_machine(),
    "crate-stack": crate_stack(),
    "mailbox-cone": mailbox_cone(),
}

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for name, prop in PROPS.items():
        src = HERE / f"{name}.sculta"
        src.write_text(f"# {name} — 焗米貓城道具,公尺 Z-up 正面 -Y,gen_props.py 產生\n"
                       + prop.text())
        glb = OUT / f"{name}.glb"
        cmd = [SCULTA, "eval", "--scene", "--json", "--critique",
               "--out", str(glb)]
        if RENDER:
            cmd += ["--render", f"/tmp/prop-{name}.png", "--view", "iso", "--size", "384"]
        cmd.append(str(src))
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(f"FAIL {name}: {r.stdout[:400]} {r.stderr[:200]}"); sys.exit(1)
        import json
        info = json.loads(r.stdout)
        tris = sum(v["tris"] for v in info["parts"].values())
        wt = all(v["watertight"] for v in info["parts"].values())
        size = glb.stat().st_size; total += size
        print(f"{name:16s} parts={len(info['parts']):2d} tris={tris:5d} "
              f"glb={size//1024:3d}KB watertight={wt}")
    print(f"TOTAL {len(PROPS)} props, {total//1024} KB")

if __name__ == "__main__":
    main()
