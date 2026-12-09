"""
POWER DIVIDE Phase 10A - mid boss "Purge Captain" hybrid exterior (owner: agent P).

Build:  node blender/build.mjs purge      (src/assets/models/purge.glb, blender/source/purge.blend)
Wiring: src/robot/hybrid/models/purge.ts (+ PURGE_HYBRID hooks in src/robot/models/boss/purge.ts).

Rig units (the boss rig is scaled x2 by config/enemies.ts). Segments and their origins (= rig nodes):
  torso                 waist (rig spine); PURGE_LAYOUT sockets: arms (+-0.98, 0.96, 0.02), head (0, 0.94, 0.18),
                        core (0, 0.56, 0.44), back (0, 0.62, -0.42)
  ramS / ramR           flank ram pivot (local +Y along the ram): barrel / telescoping rod (animator 'ramRod')
  head                  neck joint, face +Z (the TS module scales it x1.2 like the procedural head)
  armU_<w>.<S> / armF_<w>.<S>  shoulder joint / elbow (w = ham | gun, S = L | R side variants)
  hammer / hammerHead   wrist / haft extension group (head centre y -0.75, -Z face = tip at z -0.573)
  gun.<S> / gunBarrels  wrist / barrel spinner (recoil group at y -0.3; muzzle at y -0.7 in it)
  back / turret / turretBarrel   back socket / turret yaw node (0.46, 0.95, -0.02) / barrel node (0, 0.11, 0.22)
  pelvis / thigh.<S> / shin.<S> / foot.<S>   legs_purge nodes (hip (+-0.3, -0.13, 0), thigh 0.5, shin 0.48, ankle 0.13)
Plate ids / zones = the Phase 9 procedural captain (purge.ts): shoulder.L/R + shoulderLame.L/R (shoulder),
chestOuter.L/R + collar (chestOuter), chest.L/R (chest), back.L/R (back), abdomen (pelvis),
head.helmet / head.jaw (headOuter), upperArm / upperArmBand (upperArm), forearm / elbowCap (forearm),
gunShroud (forearm), pelvis.F / pelvis.B / tasset.L/R (pelvis), thighX / thighX.F (thigh), kneeX / shinX (shin), footX (foot).

Design (user spec 4.3): a heavy military war machine, not a toy: cast / rolled armour slabs with wide
chamfers, stepped multi-layer pauldrons (hood sections, rolled rims, smoke-launcher rack), a sloped glacis
breastplate, a high gorget and a flared military helmet sunk between the shoulders, big hydraulic rams,
heavy joints and shafts, a core deep behind an armoured bezel and guard bars, worn paint and battle damage.
"""
import bpy, math, os, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import pdkit as K
from pdkit import G
from pdkit_purge import *

K.reset()
# preview colours close to the in-game captain (bodyColor 0x6a5a4a, olive sub-plates, muted marking paint)
for k, c in {'armor': (0.42, 0.36, 0.3), 'armor2': (0.36, 0.32, 0.28), 'part': (0.3, 0.31, 0.25), 'part2': (0.25, 0.24, 0.22),
             'paint': (0.45, 0.33, 0.25), 'accent': (0.55, 0.33, 0.2), 'frame': (0.2, 0.2, 0.21), 'inner': (0.09, 0.09, 0.1),
             'trim': (0.45, 0.45, 0.46), 'rod': (0.8, 0.82, 0.84), 'rust': (0.4, 0.22, 0.12), 'eye': (1.0, 0.45, 0.15),
             'glow': (1.0, 0.5, 0.2), 'energy': (1.0, 0.45, 0.15), 'core': (0.3, 0.9, 1.0), 'hazard': (0.85, 0.65, 0.1),
             'heat': (0.25, 0.24, 0.23), 'rubber': (0.07, 0.07, 0.07)}.items():
    K.mat(k, c)

SH = (0.98, 0.96, 0.02)
CORE = (0.0, 0.56, 0.44)
BACKS = (0.0, 0.62, -0.42)
RAM_A = (0.62, 0.22, 0.16)
RAM_B = (0.84, 0.84, 0.16)
SIDES = ((1, 'L'), (-1, 'R'))

# ---- draw-call budget: secondary colours become vertex tints on the base palette material
# (olive sub-plates, darker under-layers, marking paint, rust, holes); see pdkit_purge.consolidate
OLIVE_T = (0.71, 0.89, 0.86)
PAINT_T = (1.0, 0.84, 0.72)
RUST_T = (0.82, 0.56, 0.42)
ARM1 = {'part': ('armor', OLIVE_T), 'armor2': ('armor', 0.8), 'rust': ('armor', RUST_T), 'inner': ('armor', 0.32), 'frame': ('armor', 0.55),
        'trim': ('armor', 0.9), 'accent': ('armor', PAINT_T), 'paint': ('armor', PAINT_T), 'hazard': ('armor', PAINT_T), 'part2': ('armor', (0.55, 0.65, 0.6))}
APAINT = {k: v for k, v in ARM1.items() if k != 'paint'}
APT = {k: v for k, v in APAINT.items() if k not in ('trim', 'armor2')}  # + pale salvage under-layer, bare-steel rims / bolts
APT['paint'] = ('armor', PAINT_T)
FR1 = {'inner': ('frame', 0.47), 'rubber': ('frame', 0.36), 'part2': ('frame', (0.85, 0.95, 0.85)), 'part': ('frame', (0.9, 1.0, 0.9)), 'trim': ('frame', 1.0),
       'rod': ('frame', 1.0), 'paint': ('frame', PAINT_T), 'armor': ('frame', 1.0), 'rust': ('frame', RUST_T), 'accent': ('frame', PAINT_T)}
FR2 = dict(FR1, trim=('rod', 0.72), rod=('rod', 1.0), paint=('rod', (0.55, 0.42, 0.32)))
A2 = {k: v for k, v in ARM1.items() if k != 'armor2'}
ROD1 = {'frame': ('rod', 0.4)}
TOOLS = {'part2': ('part', 0.72), 'inner': ('frame', 0.47), 'rubber': ('frame', 0.36), 'trim': ('frame', 1.0), 'rod': ('frame', 1.0), 'accent': ('part', PAINT_T), 'hazard': ('part', PAINT_T)}
TOOLH = {'part2': ('part', 0.72), 'inner': ('frame', 0.47), 'rubber': ('frame', 0.36), 'trim': ('rod', 0.72), 'rust': ('part', RUST_T)}
TOOL1 = dict(TOOLS, rust=('part', RUST_T))
BARR = {'inner': ('frame', 0.47)}
TOOLB = dict(TOOLS)
TURR = {'part2': ('part', 0.72), 'accent': ('part', PAINT_T), 'glow': ('frame', 1.0)}


def octp(w, h, c):
    """Octagon (chamfered rectangle) profile w x h, corner chamfer c."""
    return [(-w / 2 + c, -h / 2), (w / 2 - c, -h / 2), (w / 2, -h / 2 + c), (w / 2, h / 2 - c), (w / 2 - c, h / 2), (-w / 2 + c, h / 2), (-w / 2, h / 2 - c), (-w / 2, -h / 2 + c)]


def mxp(pts, sx):
    return [(sx * x, y) for (x, y) in pts]


# ================================================================== TORSO
def torso_frame():
    P = []
    # waist slew bearing + gearbox + cross shaft
    P.append(lathe('wbrg', [(0.0, 0.0), (0.33, 0.0), (0.35, 0.03), (0.35, 0.11), (0.32, 0.14), (0.0, 0.14)], 20, (0, 0, 0), 'y', 'frame'))
    P.append(ring('wring', 0.335, 0.37, 0.035, (0, 0.13, 0), 'y', 'trim', 20))
    P.append(cbox('gbox', (0.6, 0.2, 0.44), (0, 0.25, -0.02), 'frame', ch=0.03))
    P.append(disc('xshaft', 0.1, 0.72, (0, 0.24, -0.04), 'x', 'inner', 12))
    for sx in (1, -1):
        P.append(disc('xcap', 0.12, 0.05, (sx * 0.38, 0.24, -0.04), 'x', 'trim', 12))
    # spine column + vertebra discs
    P.append(cbox('spine', (0.15, 0.8, 0.15), (0, 0.68, -0.2), 'frame', ch=0.02))
    for i in range(7):
        P.append(disc('vert', 0.13, 0.035, (0, 0.38 + i * 0.085, -0.2), 'y', 'inner', 10, bev=0))
    # rib hoops (open at the front), elliptic, wrapping the reactor
    for i, y in enumerate((0.42, 0.53, 0.64, 0.75, 0.85)):
        rx = 0.5 - 0.03 * abs(i - 2)
        pts = []
        for k in range(13):
            a = math.radians(55 + k * (250 / 12))
            pts.append((rx * math.sin(a), y, -0.04 + 0.33 * math.cos(a)))
        # sin/cos from +Z: a=55deg is front-left, wraps around the back to front-right
        pts = [(rx * math.sin(math.radians(a)), y, -0.04 + 0.33 * math.cos(math.radians(a))) for a in [50 + k * 260 / 12 for k in range(13)]]
        P.append(tube('rib', pts, 0.028, 'frame', 3, 6))
    for sx in (1, -1):
        P.append(cbox('stern', (0.06, 0.48, 0.06), (sx * 0.2, 0.63, 0.25), 'frame', ch=0.01))
    P.append(cbox('deckU', (1.0, 0.07, 0.66), (0, 0.9, -0.03), 'frame', ch=0.02))
    P.append(cbox('deckL', (0.92, 0.07, 0.62), (0, 0.36, -0.03), 'frame', ch=0.02))
    # shoulder yoke: tapered box beam shoulder to shoulder
    P.append(slab('yoke', [(-0.86, -0.07), (-0.4, -0.1), (0.4, -0.1), (0.86, -0.07), (0.86, 0.09), (0.4, 0.1), (-0.4, 0.1), (-0.86, 0.09)], 0.26, 'xy', (0, 0.97, -0.02), 'frame', ch=0.025))
    # reactor drum + glowing rings + cap
    P.append(lathe('reac', [(0.0, 0.38), (0.17, 0.38), (0.18, 0.4), (0.18, 0.82), (0.17, 0.84), (0.0, 0.84)], 16, (0, 0, 0), 'y', 'part2'))
    P.append(lathe('reacCap', [(0.0, 0.83), (0.22, 0.83), (0.23, 0.86), (0.2, 0.9), (0.0, 0.9)], 16, (0, 0, 0), 'y', 'frame'))
    # core housing: deep armoured bezel, heat sink fins, three guard bars + two posts (only slits glow)
    cx, cy, cz = CORE
    P.append(cbox('chouse', (0.38, 0.38, 0.2), (cx, cy, 0.31), 'frame', ch=0.04))
    P.append(lathe('bezel', [(0.13, 0.0), (0.25, 0.0), (0.27, 0.03), (0.27, 0.1), (0.24, 0.14), (0.15, 0.14), (0.13, 0.1)], 16, (cx, cy, 0.42), 'z', 'frame', bev=0.005))
    P.append(ring('bezR', 0.2, 0.235, 0.03, (cx, cy, 0.575), 'z', 'trim', 16))
    for i in range(8):
        a = i / 8 * 2 * PI + PI / 8
        P.append(cbox('fin', (0.03, 0.08, 0.09), (math.cos(a) * 0.29, cy + math.sin(a) * 0.29, 0.44), 'frame', rot=(0, 0, a + PI / 2), ch=0.006))
    for dy in (-0.08, 0.0, 0.08):
        P.append(cbox('gbar', (0.46, 0.036, 0.055), (0, cy + dy, 0.62), 'frame', ch=0.01))
    for sx in (1, -1):
        P.append(cbox('gpost', (0.065, 0.42, 0.09), (sx * 0.23, cy, 0.6), 'frame', ch=0.014))
    # ram end lugs (the live rams hang between them)
    for sx in (1, -1):
        for (x, y, z) in (RAM_A, RAM_B):
            P.append(disc('lug', 0.075, 0.16, (sx * x, y, z), 'z', 'trim', 12))
            P.append(cbox('lugb', (0.1, 0.1, 0.05), (sx * (x - 0.07 * (1 if y < 0.5 else 0.5)), y, z - 0.09), 'frame', ch=0.01))
    # neck column + neck pistons
    P.append(lathe('neck', [(0.0, 0.0), (0.15, 0.0), (0.14, 0.1), (0.12, 0.16), (0.0, 0.16)], 12, (0, 0.8, 0.12), 'y', 'frame'))
    for sx in (1, -1):
        P += ram('nram', (sx * 0.18, 0.84, -0.08), (sx * 0.1, 0.98, 0.07), 0.028, 'frame', 'rod')
    # back mount bracket
    P.append(cbox('bmount', (0.34, 0.34, 0.07), (0, 0.62, -0.395), 'frame', ch=0.02))
    P.append(cbox('bstrut', (0.12, 0.12, 0.2), (0, 0.62, -0.3), 'frame', ch=0.01))
    for sx in (1, -1):
        # yoke gusset + shoulder actuator drum (heavy joint housing) at the arm socket
        P.append(slab('guss', mxp([(0.3, 0.6), (0.62, 0.86), (0.62, 0.96), (0.3, 0.96)], sx), 0.18, 'xy', (0, 0, -0.02), 'frame', ch=0.02))
        x0 = 0.64 if sx > 0 else -0.86
        P.append(lathe('act', [(0.0, 0.0), (0.2, 0.0), (0.22, 0.03), (0.22, 0.19), (0.2, 0.22), (0.0, 0.22)], 16, (x0, SH[1], SH[2]), 'x', 'frame'))
        P.append(ring('actr', 0.18, 0.235, 0.04, (sx * 0.74, SH[1], SH[2]), 'x', 'trim', 16))
        # shoulder lift rams front / rear + waist rams (static)
        P += ram('sram', (sx * 0.44, 0.48, 0.24), (sx * 0.72, 0.86, 0.2), 0.05, 'frame', 'rod')
        P += ram('sramB', (sx * 0.42, 0.46, -0.28), (sx * 0.72, 0.86, -0.17), 0.046, 'frame', 'rod')
        P += ram('wram', (sx * 0.2, 0.16, 0.16), (sx * 0.42, 0.42, 0.22), 0.042, 'frame', 'rod')
        # cable bundles (dark) waist -> shoulder drum outside the cage
        P.append(tube('cab', [(sx * 0.24, 0.2, -0.18), (sx * 0.56, 0.5, -0.26), (sx * 0.7, 0.8, -0.14), (sx * 0.78, 0.92, -0.06)], 0.036, 'inner', 5, 6))
        P.append(tube('cab2', [(sx * 0.18, 0.22, -0.22), (sx * 0.5, 0.55, -0.32), (sx * 0.66, 0.86, -0.22)], 0.026, 'inner', 5, 6))
        # cooling fin stack on the back (under the back plates)
        for i in range(8):
            P.append(K.box('cfin', (0.22, 0.02, 0.16), (sx * 0.28, 0.38 + i * 0.065, -0.37), 'frame'))
        for x in (0.16, 0.4):
            P.append(cbox('cfpost', (0.03, 0.54, 0.17), (sx * x, 0.61, -0.37), 'trim', ch=0.006))
        # exhaust stacks (heat-shielded) rising behind the shoulders
        base = Vector((sx * 0.27, 0.86, -0.34)); top = Vector((sx * 0.31, 1.42, -0.4))
        P.append(cylAB('stack', tuple(base), tuple(top), 0.075, 'frame', 12, bev=0))
        P.append(cylAB('stackT', tuple(top), tuple(top + (top - base).normalized() * 0.06), 0.09, 'inner', 12, bev=0))
        for f in (0.3, 0.62):
            p = base.lerp(top, f)
            P.append(cylAB('stackR', tuple(p), tuple(p + (top - base).normalized() * 0.03), 0.088, 'trim', 12, bev=0))
        # perforated heat shield (slotted half shell) on the outside of each stack
        sh = cylAB('shield', tuple(base.lerp(top, 0.15) + Vector((sx * 0.01, 0, 0))), tuple(base.lerp(top, 0.85) + Vector((sx * 0.01, 0, 0))), 0.1, 'part2', 12, bev=0)
        P.append(sh)
    fr = P
    glow = []
    for sx in (1, -1):
        # glowing coolant lines: reactor top -> shoulder drums
        glow.append(tube('cool', [(sx * 0.1, 0.84, 0.12), (sx * 0.3, 0.98, 0.18), (sx * 0.62, 1.0, 0.14)], 0.022, 'glow', 5, 6))
    for y in (0.5, 0.6, 0.7):
        glow.append(ring('rring', 0.17, 0.188, 0.035, (0, y, 0), 'y', 'glow', 16))
    # core lens (the rig's core node: pdCore), deep inside the bezel
    cell = lathe('corecell', [(0.0, -0.03), (0.13, -0.03), (0.14, 0.0), (0.12, 0.03), (0.0, 0.04)], 16, (cx, cy, 0.43), 'z', 'core', bev=0)
    return fr, glow, cell


def torso_armour(seg):
    plates = []
    jy = SH[1]
    for sx, sd in SIDES:
        jx = sx * SH[0]
        # ---- shoulder.<S>: stepped multi-layer hood pauldron (boxy superellipse section), rolled rim,
        # raised olive top block, marking band, battle damage, smoke launcher rack (R) / rank fin (L)
        taper = lambda t: 1.0 - 0.16 * ((t - 0.01) / 0.5) ** 2
        Hc = (jx + sx * 0.04, jy + 0.03)
        Hp = hood(Hc, 0.47, 0.42, 3.2, sx, taper)
        und = rect(Hp, -0.42, 2.0, -0.5, 0.52, 0.0, 0.05, 'armor2', 12, 6)
        main = rect(Hp, -0.3, 1.88, -0.45, 0.47, 0.05, 0.055, 'armor', 12, 6, cut=0.08)
        top = rect(Hp, -0.18, 0.98, -0.34, 0.36, 0.105, 0.045, 'part', 8, 5)
        ridge = rect(Hp, 0.3, 0.52, -0.38, 0.4, 0.15, 0.035, 'armor', 3, 5)
        tone(ridge, 0.85)
        band = rect(Hp, 1.2, 1.34, -0.455, 0.475, 0.106, 0.01, 'paint', 2, 6, bev=0)
        rim = tube('rim', [Hp(2.0, t, 0.01) for t in (-0.5, -0.25, 0.0, 0.25, 0.52)], 0.032, 'trim', 6, 6)
        parts = [und, main, top, ridge, band, rim]
        # thick end caps (front / back): the hood reads as one solid armour mass, not a thin arch
        for tz in (0.47, -0.47):
            ss = [-0.42 + k * 2.42 / 12 for k in range(13)]
            outer = [Hp(q, tz, 0.0) for q in ss]
            inner = [Hp(q, tz, -0.3) for q in reversed(ss)]
            prof = [(x, y) for (x, y, _) in outer + inner]
            if sx < 0:
                prof = prof[::-1]
            cap = slab('pcap', prof, 0.07, 'xy', (0, 0, tz - (0.035 if tz > 0 else -0.035)), 'armor', ch=0.012)
            tone(cap, 0.86)
            parts.append(cap)
        # bolts along the top block edges
        for s_ in (-0.1, 0.9):
            parts += bolts([Hp(s_, t, 0.15) for t in (-0.26, -0.09, 0.09, 0.27)], (sx * math.sin(s_), math.cos(s_), 0), 0.022, 'trim')
        # dents / scorch / bullet holes
        dent = rect(Hp, 1.45, 1.7, 0.12, 0.3, 0.1, 0.012, 'rust', 3, 2, bev=0.003)
        parts.append(dent)
        parts += holes([Hp(1.55, t, 0.105) for t in (-0.3, -0.18, 0.38)], (sx, 0, 0), 0.02)
        if sx < 0:
            # smoke-grenade launcher rack (3 + 3 tubes) on the front-top of the hammer-side pauldron
            base = Hp(0.55, 0.36, 0.14)
            parts.append(cbox('slbase', (0.3, 0.08, 0.16), (base[0], base[1] + 0.02, base[2] - 0.02), 'part', rot=(0.0, 0, -sx * 0.3), ch=0.012))
            for i in range(3):
                for j in range(2):
                    a = Vector((base[0] + sx * (-0.09 + i * 0.09), base[1] + 0.06 + j * 0.065, base[2] - 0.06))
                    b = a + Vector((sx * 0.03, 0.06, 0.2))
                    parts.append(cylAB('slt', tuple(a), tuple(b), 0.03, 'frame', 8, bev=0))
                    parts.append(cylAB('slc', tuple(b), tuple(b + Vector((sx * 0.004, 0.008, 0.025))), 0.026, 'paint', 8, bev=0))
        else:
            # commander rank fin + whip antenna on the gun-side pauldron
            fin = slab('rfin', [(-0.26, 0.0), (0.2, 0.0), (0.12, 0.12), (-0.2, 0.17)], 0.05, 'zy', (0, 0, 0), 'part', ch=0.01)
            fin.matrix_world = Matrix.Translation(G(*Hp(0.42, 0.0, 0.14))) @ fin.matrix_world
            bake_xform(fin)
            parts.append(fin)
            parts.append(cylAB('ant', Hp(0.75, -0.3, 0.14), tuple(Vector(Hp(0.75, -0.3, 0.14)) + Vector((sx * 0.06, 0.5, -0.12))), 0.009, 'frame', 5, bev=0))
        plates.append(mkplate(seg, parts, 'shoulder.' + sd, 'shoulder', 'torso', 1, (jx + sx * 0.1, jy + 0.3, 0), rules=APT))

        # ---- shoulderLame.<S>: two stepped lames hanging down the outside of the upper arm
        l1 = rect(Hp, 2.0, 2.32, -0.42, 0.44, 0.04, 0.045, 'armor2', 4, 6)
        l2 = rect(Hp, 2.24, 2.58, -0.38, 0.4, 0.085, 0.045, 'part', 4, 6)
        st = rect(Hp, 2.46, 2.54, -0.385, 0.405, 0.131, 0.008, 'paint', 1, 6, bev=0)
        lp = [l1, l2, st]
        lp += bolts([Hp(2.1, t, 0.087) for t in (-0.3, 0.32)] + [Hp(2.36, t, 0.131) for t in (-0.28, 0.3)], (sx, -0.3, 0), 0.02, 'armor')
        for z in (-0.3, 0.32):
            lp.append(tube('strap', [Hp(1.95, z, 0.09), Hp(2.2, z, 0.1), Hp(2.4, z, 0.135)], 0.018, 'inner', 4, 4))
        plates.append(mkplate(seg, lp, 'shoulderLame.' + sd, 'shoulder', 'torso', 0, Hp(2.3, 0.0, 0.05), rules=A2))

        # ---- chestOuter.<S>: sloped glacis slab (side profile), layered top lip, olive lower band,
        # flank wrap, weld seams, chevrons (hammer side) / riveted repair patch (gun side)
        gl = slab('glacis', [(0.26, 0.6), (0.57, 0.6), (0.62, 0.68), (0.52, 0.96), (0.4, 1.06), (0.16, 1.08), (0.16, 0.6)], 0.46, 'zy', (sx * 0.39, 0, 0), 'armor', ch=0.035)
        under = slab('glu', [(0.2, 0.57), (0.55, 0.57), (0.6, 0.66), (0.5, 0.94), (0.36, 1.03), (0.1, 1.05), (0.1, 0.57)], 0.5, 'zy', (sx * 0.4, 0, -0.02), 'armor', ch=0.02)
        tone(under, 0.7)
        lip = slab('lip', [(0.12, 1.04), (0.4, 1.04), (0.46, 1.0), (0.48, 1.07), (0.38, 1.12), (0.12, 1.12)], 0.5, 'zy', (sx * 0.39, 0, 0), 'part', ch=0.015)
        bandL = cbox('gband', (0.48, 0.09, 0.08), (sx * 0.39, 0.655, 0.6), 'part', ch=0.015)
        flank = slab('gflank', [(-0.1, 0.62), (0.4, 0.62), (0.44, 0.7), (0.36, 1.0), (-0.1, 1.0)], 0.09, 'zy', (sx * 0.655, 0, 0), 'armor', ch=0.02, rot=(0, 0, sx * 0.08))
        tone(flank, 0.8)
        gp = [gl, under, lip, bandL, flank]
        gp.append(weld([(sx * 0.17, 0.63, 0.62), (sx * 0.17, 0.8, 0.585), (sx * 0.17, 0.98, 0.5)], 0.012))
        gp += bolts([(sx * 0.24, 1.0, 0.49), (sx * 0.55, 1.0, 0.49), (sx * 0.24, 0.72, 0.62), (sx * 0.55, 0.72, 0.62)], (0, 0.35, 1), 0.022, 'armor')
        if sx < 0:
            for i in range(3):
                gp.append(cbox('chev', (0.06, 0.24, 0.02), (sx * (0.24 + i * 0.12), 0.82, 0.58), 'paint', rot=(-0.37, 0, sx * 0.55), ch=0.004))
            gp += holes([(sx * 0.5, 0.9, 0.55), (sx * 0.43, 0.76, 0.6), (sx * 0.31, 0.95, 0.52)], (0, 0.35, 1))
        else:
            gp.append(cbox('patch', (0.24, 0.18, 0.03), (sx * 0.36, 0.82, 0.6), 'armor', rot=(-0.37, 0.05, 0.08), ch=0.006))
            gp += bolts([(sx * 0.26, 0.89, 0.6), (sx * 0.46, 0.9, 0.6), (sx * 0.26, 0.74, 0.65), (sx * 0.46, 0.75, 0.65)], (0, 0.35, 1), 0.016, 'trim')
        gp.append(cbox('dent', (0.16, 0.06, 0.03), (sx * 0.3, 0.98, 0.46), 'rust', rot=(-0.9, 0, sx * 0.2), ch=0.008))
        plates.append(mkplate(seg, gp, 'chestOuter.' + sd, 'chestOuter', 'torso', 0, (sx * 0.38, 0.84, 0.3), rules=APAINT))

        # ---- chest.<S> (inner layer): lower chest block with recessed vents, core-side clamp, flank plate
        blk = cbox('cblk', (0.42, 0.32, 0.32), (sx * 0.4, 0.47, 0.29), 'armor', ch=0.035)
        cp = [blk]
        for i in range(4):
            v = K.box('vent', (0.3, 0.025, 0.06), (sx * 0.41, 0.39 + i * 0.055, 0.455), 'frame')
            K.cut(blk, v)
        tone(blk, 0.82)
        cp.append(cbox('clamp', (0.045, 0.36, 0.05), (sx * 0.17, 0.52, 0.45), 'part', ch=0.008))
        sidep = cbox('cside', (0.09, 0.42, 0.52), (sx * 0.57, 0.5, -0.06), 'armor', rot=(0, 0, sx * 0.05), ch=0.025)
        cp.append(sidep)
        cp.append(cbox('cstripe', (0.095, 0.05, 0.5), (sx * 0.575, 0.33, -0.06), 'paint', rot=(0, 0, sx * 0.05), ch=0.004))
        cp += bolts([(sx * 0.24, 0.6, 0.45), (sx * 0.56, 0.6, 0.45), (sx * 0.24, 0.34, 0.45), (sx * 0.56, 0.34, 0.45)], (0, 0, 1), 0.02, 'armor')
        plates.append(mkplate(seg, cp, 'chest.' + sd, 'chest', 'torso', 0, (sx * 0.38, 0.48, 0.28), rules=ARM1))

        # ---- back.<S>: thick back plate half over the cooling fins (recessed vents, stripe, bolts)
        bk = slab('bk', mxp([(0.05, 0.3), (0.44, 0.3), (0.5, 0.4), (0.5, 0.86), (0.44, 0.94), (0.05, 0.94)], sx), 0.1, 'xy', (0, 0, -0.47), 'armor', ch=0.025)
        for i in range(5):
            v = K.box('bvent', (0.22, 0.024, 0.06), (sx * 0.29, 0.44 + i * 0.07, -0.52), 'frame')
            K.cut(bk, v)
        bp = [bk, cbox('bkstripe', (0.4, 0.05, 0.02), (sx * 0.27, 0.885, -0.522), 'paint', ch=0.004)]
        bp += bolts([(sx * 0.12, 0.88, -0.52), (sx * 0.44, 0.88, -0.52), (sx * 0.12, 0.35, -0.52), (sx * 0.44, 0.35, -0.52)], (0, 0, -1), 0.02, 'armor')
        if sx < 0:
            bp.append(cbox('bkdent', (0.12, 0.14, 0.02), (sx * 0.36, 0.52, -0.522), 'rust', rot=(0, 0, 0.3), ch=0.004))
        plates.append(mkplate(seg, bp, 'back.' + sd, 'back', 'back', 0 if sx > 0 else 1, (sx * 0.29, 0.62, -0.46), rules=ARM1))

    # ---- collar: high two-layer gorget behind / beside the sunk head (open front), marking band, rim
    def colP(s, t, off):
        R = 0.47 + 0.05 * sstep(1.0, 1.3, t) + off
        return (R * math.sin(s) * 1.02, t, 0.1 + R * 0.95 * math.cos(s))
    c1 = patch('colA', colP, [(1.55, 0.96), (1.6, 1.33)], [(2 * PI - 1.55, 0.96), (2 * PI - 1.6, 1.33)], 0.0, 0.06, 'armor', 18, 4, ks=0.4)
    c2 = patch('colB', colP, [(1.05, 0.95), (1.15, 1.14)], [(2 * PI - 1.05, 0.95), (2 * PI - 1.15, 1.14)], -0.06, 0.05, 'armor2', 18, 2, ks=0.4)
    c3 = patch('colC', colP, [(1.62, 1.22), (1.62, 1.27)], [(2 * PI - 1.62, 1.22), (2 * PI - 1.62, 1.27)], 0.0015, 0.008, 'armor2', 16, 1, ks=0.4, bev=0)
    c4 = tube('colRim', [colP(s, 1.33, -0.03) for s in [1.6 + k * (2 * PI - 3.2) / 10 for k in range(11)]], 0.035, 'trim', 4, 6)
    cp = [c1, c2, c3, c4] + bolts([colP(s, 1.05, 0.003) for s in (2.4, PI, 2 * PI - 2.4)], (0, 0, -1), 0.024, 'trim')
    plates.append(mkplate(seg, cp, 'collar', 'chestOuter', 'torso', 1, (0, 1.06, -0.12), rules=APT))

    # ---- abdomen: three overlapping armour lames over the waist gearbox + centre stripe
    def abP(s, t, off):
        R = 0.34 + 0.08 * t + off
        return (R * math.sin(s) * 1.1, t, 0.02 + R * math.cos(s))
    lam = []
    for i, (y0, y1) in enumerate([(0.12, 0.22), (0.2, 0.3), (0.28, 0.38)]):
        L = patch('ab', abP, [(-1.05 + i * 0.04, y0), (-1.0 + i * 0.04, y1)], [(1.05 - i * 0.04, y0), (1.0 - i * 0.04, y1)], 0.04 + (2 - i) * 0.035, 0.035, 'armor', 10, 1, ks=0.4)
        if i == 1:
            tone(L, 0.8)
        lam.append(L)
    lam.append(patch('abs', abP, [(-0.08, 0.13), (-0.08, 0.37)], [(0.08, 0.13), (0.08, 0.37)], 0.153, 0.008, 'paint', 2, 3, ks=0.4, bev=0))
    plates.append(mkplate(seg, lam, 'abdomen', 'pelvis', 'torso', 1, (0, 0.24, 0.12), rules=ARM1))
    return plates


def build_torso():
    seg = K.segment('torso')
    fr, glow, cell = torso_frame()
    mkframe(seg, fr, 'frame_torso', rules=FR2)
    mkframe(seg, glow, 'glow_torso')
    parent_local(cell, seg)
    torso_armour(seg)
    for nm, at in (('core', CORE), ('back', BACKS), ('neck', (0, 0.94, 0.18))):
        K.node(nm, at, seg)
    return seg


def build_rams():
    """Live flank rams: pivot space (+Y along the ram), length = |RAM_B - RAM_A|."""
    L = math.hypot(RAM_B[0] - RAM_A[0], RAM_B[1] - RAM_A[1])
    s = K.segment('ramS')
    P = [lathe('rb', [(0.0, 0.0), (0.085, 0.0), (0.09, 0.02), (0.09, L * 0.6 - 0.03), (0.1, L * 0.6 - 0.02), (0.1, L * 0.6), (0.05, L * 0.6), (0.0, L * 0.6)], 14, (0, 0, 0), 'y', 'frame')]
    P.append(ring('rbb', 0.09, 0.098, 0.03, (0, L * 0.2, 0), 'y', 'paint', 14))
    P.append(ring('rbb2', 0.09, 0.098, 0.03, (0, L * 0.38, 0), 'y', 'trim', 14))
    P.append(tube('rhose', [(0.08, 0.04, 0.03), (0.11, L * 0.3, 0.05), (0.08, L * 0.55, 0.03)], 0.02, 'inner', 4, 6))
    mkframe(s, P, 'ramS_m', rules=FR1)
    r = K.segment('ramR')
    Q = [disc('rr', 0.042, L * 0.55, (0, L * 0.6 + L * 0.15 - 0.02, 0), 'y', 'rod', 12, bev=0),
         lathe('reye', [(0.0, -0.04), (0.07, -0.04), (0.075, -0.02), (0.075, 0.02), (0.07, 0.04), (0.0, 0.04)], 12, (0, L - 0.03, 0), 'y', 'frame')]
    mkframe(r, Q, 'ramR_m', rules=ROD1)
    return s, r


# ================================================================== HEAD (origin = neck joint; x1.2 in game)
def build_head():
    seg = K.segment('head')
    fr = [lathe('hneck', [(0.0, 0.0), (0.11, 0.0), (0.13, 0.04), (0.13, 0.1), (0.11, 0.12), (0.0, 0.12)], 12, (0, 0.0, 0), 'y', 'frame'),
          ring('hnr', 0.12, 0.15, 0.03, (0, 0.06, 0), 'y', 'inner', 14),
          cbox('skull', (0.38, 0.24, 0.34), (0, 0.21, -0.01), 'frame', ch=0.04),
          cbox('face', (0.34, 0.1, 0.1), (0, 0.2, 0.14), 'inner', ch=0.015),
          disc('lensR', 0.07, 0.07, (0.075, 0.2, 0.19), 'z', 'frame', 12),
          lathe('hinge', [(0.0, -0.22), (0.055, -0.22), (0.06, -0.2), (0.06, 0.2), (0.055, 0.22), (0.0, 0.22)], 10, (0, 0.17, -0.07), 'x', 'frame'),
          cylAB('hant', (-0.14, 0.32, -0.14), (-0.17, 0.6, -0.22), 0.011, 'frame', 5, bev=0)]
    mkframe(seg, fr, 'frame_head', rules=FR1)
    eye = [cbox('slit', (0.29, 0.034, 0.02), (0, 0.2, 0.192), 'eye', ch=0.0),
           disc('lens', 0.05, 0.02, (0.075, 0.2, 0.225), 'z', 'eye', 12, bev=0)]
    e = K.node('eyes', (0, 0.2, 0.2), seg)
    eo = join(eye, 'eyes_head')
    w = eo.matrix_world.copy()
    eo.parent = e
    eo.matrix_parent_inverse = Matrix.Identity(4)
    eo.matrix_basis = Matrix.Translation(-G(0, 0.2, 0.2)) @ w

    # ---- head.helmet: flared military helmet (revolved shell, non-uniform), cut by a sloped plane so
    # the brow sits low over the visor and the neck guard drops deep at the back; brow armour, ridge,
    # side bolts, marking band, dent and scorch
    prof = [(0.33, 0.12), (0.335, 0.135), (0.3, 0.17), (0.29, 0.22), (0.285, 0.28), (0.265, 0.34), (0.23, 0.4), (0.17, 0.448),
            (0.09, 0.474), (0.0, 0.48), (0.0, 0.445), (0.08, 0.44), (0.15, 0.415), (0.2, 0.375), (0.235, 0.325), (0.25, 0.27),
            (0.255, 0.22), (0.265, 0.17), (0.3, 0.13)]
    hel = lathe('helm', prof, 28, (0, 0, -0.03), 'y', 'armor', bev=0)
    hel.scale = (1.06, 1.0, 1.04)
    bake_xform(hel)
    hel.data.transform(Matrix.Identity(4))
    cutter = K.box('hcut', (1.2, 0.6, 1.2), (0, -0.1, 0.0), 'frame', None, (-0.26, 0, 0))
    K.cut(hel, cutter)
    K.apply_mods(hel)
    bevel(hel, 0.006, 1, 40)
    for p in hel.data.polygons:
        p.use_smooth = True
    # visor peak: a thick curved brim jutting forward over the eye slit (follows the helmet curvature)
    brow = lathe('brow', [(0.26, 0.262), (0.37, 0.238), (0.38, 0.214), (0.36, 0.205), (0.27, 0.228)], 16, (0, 0, -0.03), 'y', 'armor', bev=0.006, arc=(-1.05, 1.05))
    brow.scale = (1.06, 1.0, 1.04)
    bake_xform(brow)
    tone(brow, 0.78)
    # low crest ridge front to back
    ridge = slab('ridge', [(-0.3, 0.0), (0.2, 0.0), (0.16, 0.035), (-0.28, 0.03)], 0.07, 'zy', (0, 0.472, -0.03), 'part', ch=0.01)
    hp = [hel, brow, ridge]
    for sx in (1, -1):
        # thick ear guards: curved side bands down the helmet skirt, bolted
        a0, a1 = (1.05, 2.25) if sx > 0 else (-2.25, -1.05)
        eg = lathe('earG', [(0.3, 0.12), (0.34, 0.12), (0.35, 0.14), (0.35, 0.31), (0.34, 0.33), (0.3, 0.33)], 10, (0, 0, -0.03), 'y', 'armor', bev=0.006, arc=(a0, a1))
        eg.scale = (1.06, 1.0, 1.04)
        bake_xform(eg)
        tone(eg, 0.85)
        hp.append(eg)
        hp += bolts([(sx * 0.37, 0.29, -0.02), (sx * 0.37, 0.29, -0.2), (sx * 0.37, 0.16, -0.2), (sx * 0.37, 0.16, -0.02)], (sx, 0, 0), 0.018, 'armor')
    band = lathe('hband', [(0.296, 0.0), (0.3, 0.0), (0.3, 0.035), (0.296, 0.035)], 28, (0, 0.3, -0.03), 'y', 'paint', bev=0, arc=(PI * 0.62, PI * 1.38))
    band.scale = (1.07, 1.0, 1.01)
    bake_xform(band)
    hp.append(band)
    hp.append(cbox('hdent', (0.12, 0.03, 0.1), (0.16, 0.42, 0.08), 'rust', rot=(0.5, 0.3, 0.5), ch=0.008))
    mkplate(seg, hp, 'head.helmet', 'headOuter', 'head', 1, (0, 0.32, -0.02), rules=ARM1)

    # ---- head.jaw: faceted respirator mask: angled cheek plates, forward ridge, chin guard, filters, grille
    jp = []
    for sx in (1, -1):
        jp.append(cbox('jch', (0.18, 0.16, 0.035), (sx * 0.09, 0.1, 0.24), 'armor', rot=(-0.12, sx * 0.45, 0), ch=0.01))
        jp.append(lathe('filt', [(0.0, 0.0), (0.045, 0.0), (0.05, 0.015), (0.05, 0.07), (0.04, 0.08), (0.0, 0.08)], 10, (sx * 0.12, 0.05, 0.23), 'z', 'frame'))
    jp.append(cbox('jrid', (0.05, 0.17, 0.05), (0, 0.1, 0.285), 'armor', rot=(-0.12, PI / 4, 0), ch=0.01))
    jp.append(slab('chin', [(-0.02, 0.0), (0.12, 0.0), (0.15, 0.05), (-0.02, 0.065)], 0.24, 'zy', (0, -0.01, 0.15), 'armor', ch=0.012))
    for i in range(3):
        jp.append(K.box('gr', (0.07, 0.01, 0.012), (0, 0.035 + i * 0.022, 0.3), 'inner', None, (-0.3, 0, 0)))
    for o in jp:
        if o.data.materials and o.data.materials[0].name == 'armor':
            tone(o, 0.82)
    mkplate(seg, jp, 'head.jaw', 'headOuter', 'head', 0, (0, 0.1, 0.14), rules=ARM1)
    return seg


# ================================================================== ARMS (origin = shoulder joint, hangs -Y)
def build_arm(kind, s, sd):
    U, F = (0.52, 0.42) if kind == 'ham' else (0.5, 0.32)
    full = kind == 'ham'
    su = K.segment('armU_%s_%s' % (kind, sd))
    sf = K.segment('armF_%s_%s' % (kind, sd))
    fr = [K.sphere('ball', 1, (0, 0, 0), 'frame', None, (0.2, 0.2, 0.2), 16, 10),
          ring('bring', 0.18, 0.225, 0.05, (0, 0, 0), 'x', 'trim', 16),
          ring('bring2', 0.12, 0.16, 0.03, (0, -0.1, 0), 'y', 'inner', 14),
          cbox('hum', (0.14, U - 0.12, 0.14), (0, -U / 2, 0), 'frame', ch=0.02),
          cbox('lug', (0.08, 0.07, 0.09), (0, -0.13, 0.1), 'frame', ch=0.01)]
    bake_xform(fr[0])
    for p in fr[0].data.polygons:
        p.use_smooth = True
    for sx in (1, -1):
        fr.append(cbox('fork', (0.045, 0.22, 0.19), (sx * 0.125, -U + 0.05, 0), 'frame', ch=0.012))
    fr += ram('damp', (s * 0.11, -0.1, -0.11), (s * 0.11, -U + 0.1, -0.12), 0.036, 'frame', 'rod')
    fr.append(tube('ahose', [(-s * 0.08, -0.04, -0.09), (-s * 0.13, -U * 0.5, -0.11), (-s * 0.08, -U + 0.04, -0.07)], 0.024, 'inner', 4, 6))
    mkframe(su, fr, 'armU_frame', rules=FR1)
    aw = 0.44
    yc, h = -U * 0.46, U * 0.68
    # upperArm: heavy outer slab (chamfered), rear slab, olive outer layer, marking band, bolts, holes
    ua = [cbox('uo', (aw * 0.5, h, aw), (s * aw * 0.26, yc, 0), 'armor', ch=0.04),
          cbox('ur', (aw * 0.9, h * 0.86, 0.08), (0, yc - 0.01, -aw * 0.46), 'armor', ch=0.02),
          cbox('ul', (0.06, h * 0.72, aw * 0.82), (s * (aw * 0.51 + 0.025), yc, 0), 'part', ch=0.015),
          cbox('upaint', (0.062, 0.05, aw * 0.84), (s * (aw * 0.51 + 0.03), yc - h * 0.3, 0), 'paint', ch=0.004)]
    tone(ua[1], 0.7)
    ua += bolts([(s * (aw * 0.51 + 0.055), yc + h * 0.3, aw * 0.3), (s * (aw * 0.51 + 0.055), yc + h * 0.3, -aw * 0.3)], (s, 0, 0), 0.02, 'armor')
    ua += holes([(s * (aw * 0.51 + 0.055), yc - h * 0.05, 0.08), (s * (aw * 0.51 + 0.055), yc + h * 0.1, -0.06)], (s, 0, 0))
    mkplate(su, ua, 'upperArm', 'upperArm', 'arm', 0, (s * 0.04, -U * 0.45, 0), rules=ARM1)
    # upperArmBand: octagonal reinforced ring at the top of the upper arm
    bd = [lathe('band', [(0.18, -0.07), (0.25, -0.07), (0.265, -0.05), (0.265, 0.05), (0.25, 0.07), (0.18, 0.07)], 8, (0, -0.13, 0), 'y', 'armor', bev=0.006),
          ring('bandT', 0.25, 0.272, 0.025, (0, -0.075, 0), 'y', 'trim', 8)]
    tone(bd[0], 0.85)
    mkplate(su, bd, 'upperArmBand', 'upperArm', 'arm', 1, (0, -0.12, 0), rules=ARM1)

    ff = [lathe('ehinge', [(0.0, -0.13), (0.11, -0.13), (0.125, -0.11), (0.125, 0.11), (0.11, 0.13), (0.0, 0.13)], 14, (0, 0, 0), 'x', 'frame'),
          ring('ehr', 0.1, 0.13, 0.02, (0, 0, 0), 'x', 'rod', 14),
          lathe('wring', [(0.0, -0.04), (0.12, -0.04), (0.13, -0.02), (0.13, 0.02), (0.12, 0.04), (0.0, 0.04)], 12, (0, -F + 0.03, 0), 'y', 'frame'),
          cbox('flug', (0.07, 0.07, 0.08), (0, -0.15, 0.1), 'frame', ch=0.01),
          cbox('fmid', (0.12, 0.07, 0.08), (0, -F * 0.5, 0), 'inner', ch=0.01)]
    for sx in (1, -1):
        ff.append(cbox('fstr', (0.05, F - 0.08, 0.08), (sx * 0.075, -F / 2, 0), 'frame', ch=0.01))
    mkframe(sf, ff, 'armF_frame', rules=FR1)
    if full:
        fw, fh, yf = 0.46, F * 0.82, -F * 0.52
        fa = [lathe('gaunt', [(fw * 0.47, -fh / 2), (fw * 0.6, -fh / 2), (fw * 0.6, -fh / 2 + 0.04), (fw * 0.52, fh / 2), (fw * 0.4, fh / 2)], 8, (0, yf, 0.01), 'y', 'armor', bev=0.008),
              cbox('fol', (0.06, fh * 0.9, fw * 0.9), (s * (fw * 0.58 + 0.02), yf, 0.01), 'part', ch=0.015),
              lathe('fring', [(fw * 0.59, -0.03), (fw * 0.625, -0.03), (fw * 0.625, 0.03), (fw * 0.59, 0.03)], 8, (0, yf - fh * 0.38, 0.01), 'y', 'paint', bev=0),
              cbox('fdent', (0.12, 0.1, 0.03), (-s * 0.06, yf + fh * 0.1, fw * 0.56), 'rust', rot=(0, 0, 0.3), ch=0.006)]
        for i in range(3):
            fa.append(cbox('frib', (0.07, 0.03, fw * 0.8), (s * (fw * 0.62 + 0.02), yf + fh * (0.28 - i * 0.22), 0.01), 'part', ch=0.006))
        mkplate(sf, fa, 'forearm', 'forearm', 'arm', 0, (0, yf, 0), rules=ARM1)
    ec = [cbox('ecap', (0.28, 0.26, 0.1), (0, 0, -0.17), 'armor', ch=0.025),
          lathe('stud', [(0.0, 0.0), (0.065, 0.0), (0.07, 0.02), (0.03, 0.13), (0.0, 0.135)], 6, (0, 0, -0.21), 'z', 'frame', bev=0),
          cbox('epaint', (0.285, 0.04, 0.02), (0, 0.085, -0.222), 'paint', ch=0.003)]
    # the stud points backwards (-Z): lathe axis z grows toward +Z, so mirror it
    st = ec[1]
    st.data.transform(Matrix.Translation(G(0, 0, -0.21)) @ Matrix.Scale(-1, 4, G(0, 0, 1).normalized()) @ Matrix.Translation(-G(0, 0, -0.21)))
    st.data.flip_normals()
    tone(ec[0], 0.82)
    mkplate(sf, ec, 'elbowCap', 'forearm', 'arm', 1, (0, 0, -0.14), rules=ARM1)
    return su, sf


# ================================================================== HAMMER (wrist space; head in ext space)
HC = -0.75
HS = 1.22
TIPZ = -0.47 * HS


def build_hammer():
    s = K.segment('hammer')
    P = [lathe('hcol', [(0.0, 0.0), (0.15, 0.0), (0.16, -0.02), (0.16, -0.06), (0.14, -0.08), (0.0, -0.08)], 14, (0, 0.02, 0), 'y', 'frame'),
         cbox('hblk', (0.3, 0.22, 0.3), (0, -0.15, 0), 'part', ch=0.03),
         cbox('hacc', (0.31, 0.045, 0.31), (0, -0.08, 0), 'accent', ch=0.006),
         lathe('sleeve', [(0.0, -0.18), (0.085, -0.18), (0.095, -0.2), (0.09, -0.48), (0.105, -0.49), (0.105, -0.54), (0.0, -0.54)], 12, (0, 0, 0), 'y', 'frame')]
    for y in (-0.27, -0.33, -0.39):
        P.append(ring('grip', 0.088, 0.1, 0.035, (0, y, 0), 'y', 'inner', 12))
    for sx in (1, -1):
        P += ram('hpis', (sx * 0.14, -0.16, 0.08 * sx), (sx * 0.1, -0.47, 0.06 * sx), 0.032, 'frame', 'rod')
    P.append(tube('hhose', [(0.13, 0.15, -0.1), (0.18, -0.05, -0.12), (0.1, -0.3, -0.08)], 0.026, 'inner', 4, 6))
    mkframe(s, P, 'hammer_m', rules=TOOLS)

    h = K.segment('hammerHead')
    Q = [disc('ihaft', 0.064, 0.62, (0, HC + 0.2 * HS + 0.3, 0), 'y', 'rod', 12, bev=0)]
    for y in (0.1, 0.16, 0.22):
        Q.append(ring('igrip', 0.064, 0.075, 0.035, (0, HC + 0.2 * HS + y, 0), 'y', 'inner', 12))
    # head socket collar + heavy strap brackets down both side faces
    Q.append(lathe('sock', [(0.0, 0.0), (0.2, 0.0), (0.21, 0.03), (0.17, 0.13), (0.1, 0.16), (0.0, 0.16)], 12, (0, HC + 0.25, 0), 'y', 'frame'))
    # head: forged octagonal block along Z (faces = +-Z), stepped reinforcement belt, face drums with impact grid
    W2, H2 = 0.4, 0.33
    Q.append(slab('hblock', octp(2 * W2, 2 * H2, 0.15), 0.88, 'xy', (0, HC, 0), 'part', ch=0.014))
    Q.append(slab('hbelt', octp(2 * W2 + 0.06, 2 * H2 + 0.06, 0.16), 0.24, 'xy', (0, HC, 0), 'part2', ch=0.01))
    for z in (1, -1):
        # thick stepped face drum + marking ring + replaceable impact plate with a raised stud grid
        Q.append(slab('fdrum', octp(0.86, 0.76, 0.22), 0.08, 'xy', (0, HC, z * 0.47), 'frame', ch=0.012))
        Q.append(slab('mring', octp(0.84, 0.74, 0.21), 0.04, 'xy', (0, HC, z * 0.415), 'accent', ch=0.004))
        Q.append(cbox('fplate', (0.56, 0.52, 0.04), (0, HC, z * 0.528), 'trim', ch=0.02))
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                Q.append(cbox('stud', (0.11, 0.11, 0.03), (i * 0.155, HC + j * 0.15, z * 0.555), 'frame', ch=0.012))
    for sx in (1, -1):
        # side armour cheek + glowing vent slits + bolts; hydraulic pile rams along each side
        Q.append(cbox('cheek', (0.05, 0.42, 0.56), (sx * (W2 + 0.025), HC, 0), 'part2', ch=0.012))
        for dy in (-0.06, 0.06):
            Q.append(cbox('slitf', (0.03, 0.05, 0.34), (sx * (W2 + 0.05), HC + dy, 0), 'frame', ch=0.006))
        Q += bolts([(sx * (W2 + 0.05), HC + dy, dz) for dy in (0.16, -0.16) for dz in (0.22, -0.22)], (sx, 0, 0), 0.026, 'trim')
        for zz in (0.22, -0.22):
            Q += ram('pile', (sx * 0.24, HC + 0.44, 0.0), (sx * 0.39, HC + 0.18, zz), 0.03, 'frame', 'rod')
    Q.append(cbox('hhaz', (2 * W2 + 0.012, 0.05, 0.2), (0, HC + 0.2, 0), 'hazard', ch=0.004))
    Q.append(cbox('hdent', (0.03, 0.16, 0.22), (-W2 - 0.02, HC - 0.06, -0.14), 'rust', ch=0.006))
    Q.append(cbox('hchip', (0.2, 0.03, 0.12), (0.05, HC - H2 - 0.005, 0.2), 'rust', ch=0.006))
    glow = []
    for sx in (1, -1):
        for dy in (-0.06, 0.06):
            glow.append(K.box('slit', (0.012, 0.02, 0.28), (sx * (W2 + 0.066), HC + dy, 0), 'energy'))
    mkframe(h, Q + glow, 'hammerHead_m', rules=TOOLH)
    K.node('tip', (0, HC, TIPZ), h)
    return s, h


# ================================================================== GUN (wrist space)
def build_gun(s, sd):
    g = K.segment('gun_' + sd)
    P = [cbox('rec', (0.34, 0.56, 0.38), (0, 0.06, 0), 'part', ch=0.04),
         cbox('recb', (0.3, 0.1, 0.34), (0, -0.26, 0), 'frame', ch=0.02),
         cbox('reca', (0.35, 0.05, 0.39), (0, 0.29, 0), 'accent', ch=0.006),
         lathe('drum', [(0.0, -0.1), (0.21, -0.1), (0.23, -0.08), (0.23, 0.08), (0.21, 0.1), (0.0, 0.1)], 18, (s * 0.31, 0.06, -0.06), 'x', 'part2'),
         ring('drumr', 0.2, 0.24, 0.04, (s * 0.31, 0.06, -0.06), 'x', 'accent', 18),
         lathe('drumc', [(0.0, 0.0), (0.1, 0.0), (0.12, 0.02), (0.0, 0.03)], 12, (s * 0.415 if s > 0 else s * 0.415 - 0.03, 0.06, -0.06), 'x', 'frame', bev=0),
         cbox('feed', (0.12, 0.16, 0.12), (s * 0.2, -0.1, -0.02), 'frame', ch=0.015),
         cylAB('grail', (-s * 0.1, 0.24, 0.22), (-s * 0.1, -0.14, 0.22), 0.02, 'frame', 6, bev=0),
         disc('gcyl', 0.07, 0.16, (0, 0.18, -0.24), 'y', 'frame', 10),
         tube('ghose', [(0, 0.26, -0.24), (-s * 0.1, 0.34, -0.16), (-s * 0.08, 0.4, -0.04)], 0.022, 'inner', 4, 6)]
    mkframe(g, P, 'gun_m', rules=TOOL1)
    sh = [cbox('shr', (0.44, 0.52, 0.08), (0, 0.06, 0.235), 'armor', ch=0.025),
          cbox('shs', (0.08, 0.48, 0.34), (-s * 0.215, 0.06, 0.06), 'armor', ch=0.02),
          cbox('shp', (0.445, 0.05, 0.085), (0, -0.14, 0.236), 'paint', ch=0.004)]
    tone(sh[1], 0.75)
    for i in range(3):
        v = K.box('shv', (0.03, 0.07, 0.1), (-0.12 + i * 0.12, 0.12, 0.28), 'frame', None, (0, 0, 0.6))
        K.cut(sh[0], v)
    sh += bolts([(-0.17, 0.28, 0.275), (0.17, 0.28, 0.275), (-0.17, -0.1, 0.275), (0.17, -0.1, 0.275)], (0, 0, 1), 0.018, 'armor')
    sh += holes([(0.08, 0.0, 0.276), (-0.05, -0.05, 0.276)], (0, 0, 1))
    mkplate(g, sh, 'gunShroud', 'forearm', 'arm', 0, (0, 0.05, 0.08), rules=ARM1)
    return g


def build_barrels():
    b = K.segment('gunBarrels')
    P = [disc('bcore', 0.048, 0.66, (0, -0.34, 0), 'y', 'inner', 8, bev=0),
         lathe('bclA', [(0.0, -0.035), (0.15, -0.035), (0.155, 0.0), (0.15, 0.035), (0.0, 0.035)], 12, (0, -0.03, 0), 'y', 'frame'),
         lathe('bclB', [(0.0, -0.025), (0.14, -0.025), (0.14, 0.025), (0.0, 0.025)], 12, (0, -0.36, 0), 'y', 'frame'),
         lathe('bclC', [(0.0, -0.04), (0.145, -0.04), (0.13, 0.04), (0.0, 0.04)], 12, (0, -0.64, 0), 'y', 'frame')]
    heat = []
    for i in range(6):
        a = i / 6 * 2 * PI
        heat.append(K.cyl('brl', 0.034, 0.66, (math.cos(a) * 0.09, -0.35, math.sin(a) * 0.09), 'y', 'heat', None, 8))
    mkframe(b, P + heat, 'barrels_m', rules=BARR)
    return b


# ================================================================== BACK TURRET
def build_back():
    s = K.segment('back')
    P = [cbox('bpl', (0.52, 0.52, 0.08), (0, 0.02, -0.04), 'frame', ch=0.02)]
    P += bolts([(-0.2, 0.2, -0.085), (0.2, 0.2, -0.085), (-0.2, -0.16, -0.085), (0.2, -0.16, -0.085)], (0, 0, -1), 0.022, 'trim')
    pyl = cylAB('pyl', (0.06, 0.08, -0.12), (0.46, 0.86, -0.04), 0.09, 'part2', 4, bev=0.01)
    P.append(pyl)
    P.append(cbox('pcap', (0.26, 0.12, 0.28), (0.46, 0.86, -0.02), 'part', ch=0.02))
    P += ram('bpis', (0.2, -0.08, -0.14), (0.44, 0.76, -0.1), 0.042, 'frame', 'rod')
    P.append(cbox('ammo', (0.34, 0.38, 0.24), (-0.14, -0.04, -0.2), 'part2', ch=0.025))
    P.append(cbox('ammoA', (0.35, 0.05, 0.25), (-0.14, 0.1, -0.2), 'accent', ch=0.005))
    P.append(cbox('ammoH', (0.3, 0.05, 0.02), (-0.14, -0.16, -0.322), 'hazard', ch=0.003))
    P.append(tube('belt', [(-0.14, 0.14, -0.18), (-0.02, 0.55, -0.26), (0.3, 0.9, -0.16), (0.44, 0.96, -0.06)], 0.036, 'inner', 6, 6))
    mkframe(s, P, 'back_m', rules=TOOLB)
    t = K.segment('turret')
    T = [lathe('tring', [(0.0, -0.06), (0.18, -0.06), (0.19, -0.04), (0.19, 0.0), (0.17, 0.02), (0.0, 0.02)], 14, (0, 0, 0), 'y', 'frame'),
         slab('thull', [(-0.2, 0.0), (0.22, 0.0), (0.28, 0.06), (0.2, 0.22), (-0.16, 0.24), (-0.22, 0.12)], 0.36, 'zy', (0, 0.01, 0.0), 'part', ch=0.025),
         cbox('tacc', (0.37, 0.035, 0.3), (0, 0.2, -0.02), 'accent', ch=0.004)]
    for sx in (1, -1):
        T.append(slab('tside', [(-0.18, 0.02), (0.2, 0.02), (0.24, 0.08), (0.18, 0.2), (-0.16, 0.2)], 0.05, 'zy', (sx * 0.2, 0.0, 0.02), 'part2', ch=0.012, rot=(0, 0, sx * 0.1)))
    T.append(cbox('tsens', (0.07, 0.1, 0.12), (-0.12, 0.27, 0.06), 'frame', ch=0.012))
    T.append(K.box('tlamp', (0.012, 0.03, 0.02), (-0.12, 0.28, 0.125), 'glow'))
    mkframe(t, T, 'turret_m', rules=TURR)
    br = K.segment('turretBarrel')
    B = [cbox('mant', (0.28, 0.15, 0.13), (0, 0, 0.04), 'frame', ch=0.02)]
    for sx in (1, -1):
        B.append(disc('tb', 0.042, 0.46, (sx * 0.065, 0, 0.3), 'z', 'heat', 10, bev=0))
        B.append(disc('tbj', 0.056, 0.06, (sx * 0.065, 0, 0.16), 'z', 'frame', 10))
        B.append(cbox('tmz', (0.085, 0.085, 0.09), (sx * 0.065, 0, 0.53), 'frame', ch=0.012))
    mkframe(br, B, 'turretBarrel_m')
    return s, t, br


# ================================================================== LEGS (legs_purge node spaces)
T_, S_, AH = 0.5, 0.48, 0.13


def lt(sd):
    return 'legL' if sd == 'L' else 'legR'


def build_pelvis():
    p = K.segment('pelvis')
    P = [cbox('pblk', (0.68, 0.24, 0.44), (0, -0.07, 0), 'frame', ch=0.04),
         disc('hipax', 0.1, 0.86, (0, -0.13, 0), 'x', 'inner', 12),
         ring('ptop', 0.26, 0.32, 0.04, (0, 0.03, 0), 'y', 'trim', 18)]
    for sx in (1, -1):
        P += ram('pram', (sx * 0.16, 0.02, -0.17), (sx * 0.32, -0.14, -0.11), 0.03, 'frame', 'rod')
    mkframe(p, P, 'pelvis_m', rules=FR1)
    pf = [slab('pf', [(-0.27, -0.22), (0.27, -0.22), (0.31, -0.12), (0.29, 0.03), (-0.29, 0.03), (-0.31, -0.12)], 0.1, 'xy', (0, 0, 0.25), 'armor', rot=(-0.1, 0, 0), ch=0.02),
          cbox('pfs', (0.46, 0.05, 0.02), (0, -0.18, 0.305), 'paint', rot=(-0.1, 0, 0), ch=0.003)]
    pf += bolts([(-0.21, -0.0, 0.3), (0.21, -0.0, 0.3)], (0, 0, 1), 0.02, 'armor')
    mkplate(p, pf, 'pelvis.F', 'pelvis', 'legs', 0, (0, -0.1, 0.24), rules=ARM1)
    pb = [cbox('pb', (0.62, 0.24, 0.1), (0, -0.06, -0.255), 'armor', ch=0.025)]
    tone(pb, 0.8)
    mkplate(p, pb, 'pelvis.B', 'pelvis', 'legs', 1, (0, -0.06, -0.24), rules=ARM1)
    for sx, sd in SIDES:
        ts = [cbox('tas', (0.08, 0.32, 0.44), (sx * 0.45, -0.16, 0.0), 'armor', rot=(0, 0, sx * 0.22), ch=0.02),
              cbox('tas2', (0.06, 0.13, 0.4), (sx * 0.5, -0.31, 0.0), 'part', rot=(0, 0, sx * 0.3), ch=0.012)]
        ts += bolts([(sx * 0.485, -0.06, 0.14), (sx * 0.485, -0.06, -0.14)], (sx, 0.2, 0), 0.018, 'armor')
        mkplate(p, ts, 'tasset.' + sd, 'pelvis', lt(sd), 2, (sx * 0.42, -0.14, 0), rules=ARM1)
    return p


def build_leg(side, sd):
    th = K.segment('thigh_' + sd)
    P = [lathe('hipj', [(0.0, -0.13), (0.13, -0.13), (0.145, -0.11), (0.145, 0.11), (0.13, 0.13), (0.0, 0.13)], 14, (0, 0, 0), 'x', 'frame'),
         ring('hipr', 0.09, 0.15, 0.03, (side * 0.13, 0, 0), 'x', 'trim', 14),
         cbox('fem', (0.13, T_ - 0.1, 0.13), (0, -T_ / 2, 0), 'frame', ch=0.02),
         cbox('tlug', (0.08, 0.08, 0.08), (0, -0.1, 0.12), 'frame', ch=0.01)]
    P += ram('tram', (0, -0.08, -0.11), (0, -T_ + 0.08, -0.11), 0.036, 'frame', 'rod')
    P.append(tube('those', [(side * 0.08, -0.02, -0.06), (side * 0.13, -T_ * 0.5, -0.08), (side * 0.08, -T_ + 0.04, -0.05)], 0.022, 'inner', 4, 6))
    mkframe(th, P, 'thigh_m', rules=FR1)
    yc = -T_ * 0.48
    tp = [cbox('to', (0.21, T_ * 0.82, 0.42), (side * 0.13, yc, 0.0), 'armor', ch=0.04),
          cbox('tb', (0.36, T_ * 0.72, 0.08), (side * 0.03, yc, -0.21), 'armor', ch=0.02),
          cbox('tt', (0.38, 0.09, 0.42), (side * 0.03, yc + T_ * 0.39, 0.0), 'armor', ch=0.02),
          cbox('tpaint', (0.215, 0.05, 0.425), (side * 0.13, yc - T_ * 0.24, 0.0), 'paint', ch=0.004)]
    tone(tp[1], 0.7)
    tone(tp[2], 0.82)
    tp += bolts([(side * 0.24, yc + 0.1, 0.12), (side * 0.24, yc + 0.1, -0.12)], (side, 0, 0), 0.019, 'armor')
    tp += holes([(side * 0.24, yc - 0.03, 0.04)], (side, 0, 0))
    mkplate(th, tp, 'thigh' + sd, 'thigh', lt(sd), 0, (side * 0.04, -T_ * 0.48, 0), rules=ARM1)
    yf = -T_ * 0.45
    tf = [cbox('tf', (0.25, T_ * 0.64, 0.07), (-side * 0.02, yf, 0.225), 'part', ch=0.015)]
    tf += bolts([(-side * 0.1, yf + 0.11, 0.26), (side * 0.06, yf + 0.11, 0.26), (-side * 0.1, yf - 0.11, 0.26), (side * 0.06, yf - 0.11, 0.26)], (0, 0, 1), 0.016, 'part')
    mkplate(th, tf, 'thigh' + sd + '.F', 'thigh', lt(sd), 1, (-side * 0.02, -T_ * 0.45, 0.2), rules=ARM1)

    sh = K.segment('shin_' + sd)
    Q = [lathe('knee', [(0.0, -0.14), (0.12, -0.14), (0.135, -0.12), (0.135, 0.12), (0.12, 0.14), (0.0, 0.14)], 14, (0, 0, 0), 'x', 'frame'),
         ring('kr', 0.1, 0.14, 0.02, (0, 0, 0), 'x', 'rod', 14),
         cbox('tib', (0.12, S_ - 0.06, 0.12), (0, -S_ / 2, 0), 'frame', ch=0.02),
         cbox('slugF', (0.07, 0.07, 0.08), (0, -0.08, 0.12), 'frame', ch=0.01),
         cbox('slugB', (0.07, 0.07, 0.08), (0, -0.1, -0.12), 'frame', ch=0.01)]
    mkframe(sh, Q, 'shin_m', rules=FR1)
    kp = [slab('kc', [(-0.13, -0.11), (0.13, -0.11), (0.15, 0.04), (0.08, 0.12), (-0.08, 0.12), (-0.15, 0.04)], 0.1, 'xy', (0, 0, 0.16), 'armor', rot=(0.25, 0, 0), ch=0.02),
          cbox('kcp', (0.27, 0.04, 0.02), (0, 0.05, 0.215), 'paint', rot=(0.25, 0, 0), ch=0.003)]
    tone(kp[0], 0.85)
    mkplate(sh, kp, 'knee' + sd, 'shin', lt(sd), 1, (0, 0, 0.14), rules=ARM1)
    ys = -S_ * 0.52
    sp = [slab('sg', [(-0.08, 0.22), (0.19, 0.22), (0.26, -0.05), (0.19, -0.23), (-0.08, -0.23)], 0.38, 'zy', (0, ys, 0), 'armor', ch=0.03),
          cbox('sgo', (0.08, S_ * 0.62, 0.32), (side * 0.2, ys, 0.0), 'part', rot=(0, 0, side * 0.06), ch=0.015),
          cbox('sgd', (0.1, 0.08, 0.02), (side * 0.06, ys - 0.12, 0.21), 'rust', rot=(0, 0, 0.4), ch=0.004)]
    for i in range(3):
        v = K.box('sv', (0.22, 0.02, 0.06), (0, ys + 0.1 - i * 0.06, 0.225), 'frame', None, (0, 0, 0))
        K.cut(sp[0], v)
    mkplate(sh, sp, 'shin' + sd, 'shin', lt(sd), 0, (0, -S_ * 0.5, 0.06), rules=ARM1)

    ft = K.segment('foot_' + sd)
    R = [lathe('ankle', [(0.0, -0.11), (0.085, -0.11), (0.095, -0.09), (0.095, 0.09), (0.085, 0.11), (0.0, 0.11)], 12, (0, 0, 0), 'x', 'frame'),
         cbox('sole', (0.42, 0.06, 0.66), (0, -AH + 0.03, 0.08), 'frame', ch=0.02),
         cbox('heel', (0.16, 0.06, 0.18), (0, -AH + 0.03, -0.26), 'frame', ch=0.015)]
    for x in (-0.13, 0.0, 0.13):
        R.append(cbox('toe', (0.09, 0.07, 0.17), (x, -AH + 0.035, 0.45), 'inner', ch=0.015))
    mkframe(ft, R, 'foot_m', rules=FR1)
    fp = [slab('fa', [(-0.04, 0.0), (0.3, 0.0), (0.38, -0.08), (0.36, -0.12), (-0.04, -0.12)], 0.44, 'zy', (0, 0.02, 0.0), 'armor', ch=0.025),
          cbox('fh', (0.36, 0.12, 0.16), (0, -0.05, -0.17), 'part', ch=0.02),
          cbox('fac', (0.45, 0.06, 0.09), (0, -0.08, 0.37), 'accent', ch=0.008),
          cbox('fpt', (0.3, 0.02, 0.18), (0, 0.025, 0.16), 'paint', ch=0.003)]
    mkplate(ft, fp, 'foot' + sd, 'foot', lt(sd), 0, (0, -0.05, 0.1), rules=ARM1)
    return th, sh, ft


# ================================================================== build all
torso = build_torso()
ramS, ramR = build_rams()
head = build_head()
arms = {}
for kind in ('ham', 'gun'):
    for s_, sd in SIDES:
        arms[(kind, sd)] = build_arm(kind, s_, sd)
hammer, hammerHead = build_hammer()
guns = {sd: build_gun(s_, sd) for s_, sd in SIDES}
barrels = build_barrels()
back, turret, tbarrel = build_back()
pelvis = build_pelvis()
legs = {sd: build_leg(s_, sd) for s_, sd in SIDES}

# assembled preview / AO layout: segments moved to their rest places (glb.ts ignores segment transforms)
LAY = {}
LAY[torso] = Matrix.Translation(G(0, 1.1, 0))
LAY[head] = Matrix.Translation(G(0, 1.1 + 0.94, 0.18)) @ Matrix.Scale(1.2, 4)
L_ram = math.hypot(RAM_B[0] - RAM_A[0], RAM_B[1] - RAM_A[1])


def ramM(sx):
    d = Vector(G(sx * (RAM_B[0] - RAM_A[0]), RAM_B[1] - RAM_A[1], 0)).normalized()
    q = Vector((0, 0, 1)).rotation_difference(d)
    return Matrix.Translation(G(sx * RAM_A[0], 1.1 + RAM_A[1], RAM_A[2])) @ q.to_matrix().to_4x4()


# preview only: left ram instance uses the shared segments; show them on the left side
LAY[ramS] = ramM(1)
LAY[ramR] = ramM(1)
SHL = lambda sx: Matrix.Translation(G(sx * SH[0], 1.1 + SH[1], SH[2]))
for (kind, sd), (su, sf) in arms.items():
    sx = 1 if sd == 'L' else -1
    use = (kind == 'gun' and sd == 'L') or (kind == 'ham' and sd == 'R')
    off = Matrix.Identity(4) if use else Matrix.Translation(G(sx * 4.5 + (1.2 if kind == 'gun' else -1.2), 0, -3))
    U = 0.52 if kind == 'ham' else 0.5
    LAY[su] = off @ SHL(sx)
    LAY[sf] = off @ SHL(sx) @ Matrix.Translation(G(0, -U, 0))
WR = lambda sx, U, F: SHL(sx) @ Matrix.Translation(G(0, -U - F, 0))
LAY[hammer] = WR(-1, 0.52, 0.42)
LAY[hammerHead] = WR(-1, 0.52, 0.42) @ Matrix.Translation(G(0, -0.45, 0))
LAY[guns['L']] = WR(1, 0.5, 0.32)
LAY[guns['R']] = Matrix.Translation(G(-6, 0, -3)) @ WR(-1, 0.5, 0.32)
LAY[barrels] = WR(1, 0.5, 0.32) @ Matrix.Translation(G(0, -0.3, 0))
LAY[back] = Matrix.Translation(G(0, 1.1 + BACKS[1], BACKS[2]))
LAY[turret] = LAY[back] @ Matrix.Translation(G(0.46, 0.95, -0.02))
LAY[tbarrel] = LAY[turret] @ Matrix.Translation(G(0, 0.11, 0.22))
LAY[pelvis] = Matrix.Translation(G(0, 1.1, 0))
for s_, sd in SIDES:
    th, sh_, ft = legs[sd]
    LAY[th] = LAY[pelvis] @ Matrix.Translation(G(s_ * 0.3, -0.13, 0))
    LAY[sh_] = LAY[th] @ Matrix.Translation(G(0, -T_, 0))
    LAY[ft] = LAY[sh_] @ Matrix.Translation(G(0, -S_, 0))
for o, m in LAY.items():
    o.matrix_world = m

# stats per segment (instantiated set: torso, head, 2 rams x2, ham.R + gun.L arms, hammer, gun.L, barrels, back x3, legs)
segs = [o for o in bpy.context.scene.objects if o.parent is None and o.type == 'EMPTY']
used = {'torso', 'ramS', 'ramS', 'ramR', 'head', 'armU_ham_R', 'armF_ham_R', 'armU_gun_L', 'armF_gun_L', 'hammer', 'hammerHead',
        'gun_L', 'gunBarrels', 'back', 'turret', 'turretBarrel', 'pelvis', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'}
tot_t = 0
tot_m = 0
for sgo in segs:
    ms = [o for o in sgo.children_recursive if o.type == 'MESH']
    t = tris_of(ms)
    nm = sum(max(1, len(o.data.materials)) for o in ms)
    mult = 2 if sgo.name in ('ramS', 'ramR') else 1
    if sgo.name in used:
        tot_t += t * mult
        tot_m += nm * mult
    print('SEG %-14s tris %6d  meshes(prims) %3d  objs %d' % (sgo.name, t, nm, len(ms)))
print('BOSS instantiated: tris %d prims %d' % (tot_t, tot_m))

preview = '--no-preview' not in sys.argv
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and not o.get('pd_cutter'):
        autosharp(o, 30)
for o in list(bpy.context.scene.objects):
    if o.get('pd_cutter'):
        o.hide_render = True
K.bake_ao(distance=0.08, samples=32)
apply_tone_and_ao()
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and not o.get('pd_cutter'):
        box_uv(o)
export_kit('purge')
if preview:
    allm = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    rig = [o for o in allm if not any(o.name.startswith(p) for p in ())]
    V = {'front': (0, 0.1, 1), 'q34': (0.75, 0.3, 0.65), 'side': (-1, 0.05, 0), 'back': (-0.3, 0.15, -1), 'game45': (0.45, 1.25, 0.9)}
    near = [o for o in allm if (o.matrix_world.translation - G(0, 1.5, 0)).length < 3.5]
    closeup('pc', near, V, 'full', 900)
    bare = [o for o in near if not o.get('pd_tag')]
    closeup('pc', bare, {'front': V['front'], 'q34': V['q34']}, 'bare', 800)
    upper = [o for o in near if o.matrix_world.translation.z > G(0, 1.5, 0).z]
    hd = [o for o in allm if o.parent and (o.parent == head or (o.parent.parent == head))]
    closeup('pc', hd, {'front': (0, 0.1, 1), 'q34': (0.8, 0.25, 0.6), 'side': (1, 0.05, 0)}, 'head', 600)
    hm = [o for o in allm if o.parent in (hammer, hammerHead)]
    closeup('pc', hm, {'side': (1, 0.1, 0.2), 'q34': (0.6, 0.4, 0.7)}, 'hammer', 600)
