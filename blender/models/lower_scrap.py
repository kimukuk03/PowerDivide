"""
POWER DIVIDE Phase 10A - lower-tier representative robot: the slum scrap machine (also the PLAYER's
body). Owner: agent L.

Build:  node blender/build.mjs lower_scrap        (--no-preview skips the Workbench renders)
Segments (game space, MODEL_PIPELINE.md):
  torso_light / torso_std / torso_heavy   origin = waist (rig 'spine'); sockets shoulders (+-0.62, 0.74, 0),
                                          head (0, 0.98, 0), core (0, 0.42, 0.30), back (0, 0.45, -0.30)
  head_worker / head_raider / head_scavenger / head_brute / head_welder / head_hood
                                          origin = neck joint, face +Z, node 'eyes' (rig.expr smile)
  armU (shoulder)  armF (elbow)  armS (torn stump)   LEFT arm (side +1) at the reference lengths
                                          U = 0.46 / F = 0.40; the TS module stretches the shaft between
                                          the rigid joint ends and mirrors for the right arm
  pelvis (pelvis node) / thigh (hip) / shin (knee) / foot (ankle)   LEFT leg; mirrored in TS
Plate ids = the procedural lower ids (body.ts lowerArmor, armFrame.ts, legModels.ts biped):
  torso: collar (chestOuter), chest.L / chest.R (chest), guard.L / guard.R (chest: the core guards),
  back (back), shoulder.L / shoulder.R (shoulder), abdomen + skirt (pelvis; skirt std / heavy only)
  heads: worker head.helm + head.jaw, raider head.skull + head.mandible, scavenger head.housing +
  head.probe, brute head.skull + head.jaw, welder head.shield + head.flap, hood head.hood + head.mask
  arm: upperArm, forearm (full / light variants: forearm_full / forearm_light objects), elbowCap
  legs: pelvis.F, pelvis.B, thighL, thighL.F (rust / armor2 variants), kneeL, shinL, shinL.F, footL

Design (user spec 4.1): an incomplete machine that survives by bolting scrap onto a working skeleton.
The SKELETON is the primary read: vertebral column, flat-bar half ribs (one snapped off), twin sternum
bars, an I-beam clavicle yoke with lightening holes, geared shoulder drums driven by pinion motors,
an exposed universal waist joint with a belt-driven alternator, working rams with clevis eyes, hoses
and a bare open core cradle (strap clamp ring, struts) with glowing conduits. The ARMOUR is partial,
asymmetric, cut steel sheet with real fold lines and torn notches: a car-door panel (left chest), a
fender with a rolled wheel-arch lip (right chest), a half oil drum (left shoulder), shingled lames
(right shoulder), a gas bottle + exhaust on the back. The core guards are a crooked folded sheet and
a riveted patch + strap: the core stays visible. Rust / weld burn / faded paint = vertex colour zones
(x baked AO); box UVs carry the game's lower-tier wear texture.
"""
import bpy, math, os, sys
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import pdkit as K
from pdkit import G
from pdkit_upper import parent_local, bake_xform, closeup, sstep
from pdkit_lower import *

K.reset()
for k_ in PREV:
    M(k_)

SH = (0.62, 0.74, 0.0)
HEAD = (0.0, 0.98, 0.0)
CORE = (0.0, 0.42, 0.30)
BACK = (0.0, 0.45, -0.30)

KINDS = {
    'light': dict(W=0.9, D=0.9, k=0.9, cw=0.40, skirt=False, ps=0.38 / 0.48, padD=0.42, ribs=[0.52, 0.61, 0.70, 0.79]),
    'std': dict(W=1.0, D=1.0, k=1.0, cw=0.46, skirt=True, ps=1.0, padD=0.52, ribs=[0.52, 0.61, 0.70, 0.79]),
    'heavy': dict(W=1.16, D=1.12, k=1.15, cw=0.54, skirt=True, ps=0.62 / 0.48, padD=0.67, ribs=[0.5, 0.58, 0.66, 0.74, 0.82]),
}


def mx(pts, sx):
    return [(x * sx, y) for (x, y) in pts]


def sw(pts, w):
    return [(x * w, y) for (x, y) in pts]


def plate_obj(objs, id, zone, region, order, pivot, seg):
    p = J(objs, id, 'paint')
    K.set_origin(p, pivot)
    K.plate(p, id, zone, region, order)
    parent_local(p, seg)
    return p


# ================================================================== torso frame
def torso_frame(kd, pre):
    k, W, cw = kd['k'], kd['W'], kd['cw']
    F = []   # 'frame' material
    R = []   # 'rod' material (chrome / steel)
    # ---- waist: exposed universal joint (bearing drum, drive gear, hub, cross pins)
    F.append(W_(lathe(pre + 'wdrum', [(0.0, -0.04), (0.13 * k, -0.04), (0.15 * k, -0.015), (0.15 * k, 0.075), (0.13 * k, 0.095), (0.0, 0.095)], 14, (0, 0, 0), 'y', 'frame'), 'frame'))
    R.append(W_(gear(pre + 'wgear', 0.142 * k, 16, 0.03, (0, 0.11, 0), 'y', 'rod', tooth=0.02), 'steel'))
    F.append(W_(lathe(pre + 'whub', [(0.0, 0.0), (0.085 * k, 0.0), (0.095 * k, 0.02), (0.095 * k, 0.1), (0.08 * k, 0.12), (0.0, 0.12)], 10, (0, 0.125, -0.02), 'y', 'frame'), 'dark'))
    F.append(W_(cylAB(pre + 'wx', (-0.115 * k, 0.2, -0.02), (0.115 * k, 0.2, -0.02), 0.026 * k, 'frame', 8), 'frame'))
    F.append(W_(cylAB(pre + 'wz', (0, 0.205, -0.13), (0, 0.205, 0.09), 0.022 * k, 'frame', 8), 'frame'))
    # ---- vertebral column (slight S), discs between bodies, spinous processes pointing back-down
    zs = lambda y: -0.15 - 0.018 * math.sin((y - 0.24) / 0.66 * PI)
    F.append(W_(cylAB(pre + 'cord', (0, 0.22, zs(0.22) + 0.01), (0, 0.9, zs(0.9) + 0.01), 0.022, 'frame', 8), 'dark'))
    y = 0.26
    i = 0
    while y < 0.9:
        F.append(W_(lathe(pre + 'vb', [(0.0, -0.018), (0.056 * k, -0.012), (0.056 * k, 0.012), (0.0, 0.018)], 7, (0, y, zs(y)), 'y', 'frame', bev=0), 'frame'))
        F.append(W_(boxr(pre + 'vp', (0.022, 0.06, 0.075), (0, y - 0.012, zs(y) - 0.075), 'frame', rot=(0.55, 0, 0), bev=0), 'frame'))
        if i % 2 == 0:
            F.append(W_(boxr(pre + 'vt', (0.15 * k, 0.018, 0.03), (0, y + 0.004, zs(y) - 0.01), 'frame', bev=0), 'frame'))
        y += 0.1
        i += 1
    # ---- ribs: flat-bar half hoops from the spine round to the front (open front); right 3rd snapped
    ribs = kd['ribs']
    cz, rz = 0.02, 0.19 * kd['D']
    for i, ry in enumerate(ribs):
        f = i / (len(ribs) - 1)
        rx = (cw / 2) * (0.72 + 0.32 * f)
        for sx in (1, -1):
            end = 0.42
            if sx < 0 and i == 2:
                end = 1.75               # snapped rib: ends at the flank (jagged stub)
            pts = []
            n = 6
            for j in range(n + 1):
                th = PI - 0.22 - (PI - 0.22 - end) * j / n
                dent = -0.012 if (sx > 0 and i == 1 and 1.2 < th < 2.0) else 0.0
                pts.append((sx * (rx + dent) * math.sin(th), ry + 0.018 * (1 - math.cos(th)) - 0.03, cz + rz * math.cos(th)))
            F.append(W_(sweep(pre + 'rib', pts, 0.014 * k, 0.034 * k, 'frame', up=(0, 1, 0), smooth=1), 'frame'))
            if sx < 0 and i == 2:
                # torn end: a bent splinter
                p = pts[-1]
                F.append(W_(sweep(pre + 'ribx', [p, (p[0] + 0.01, p[1] - 0.03, p[2] + 0.03)], 0.012, 0.022, 'frame', smooth=1), 'frame'))
    # sternum: twin flat bars from the core cradle up to the collar
    for sx in (1, -1):
        F.append(W_(sweep(pre + 'stern', [(sx * 0.075, 0.5, 0.19), (sx * 0.068, 0.7, 0.18), (sx * 0.055, 0.88, 0.12)], 0.03, 0.016, 'frame', up=(0, 0, 1), smooth=3), 'frame'))
    # shoulder deck round the neck + diaphragm plate
    F.append(W_(prism(pre + 'deck', [(-0.27 * W, -0.11), (0.27 * W, -0.11), (0.31 * W, 0.0), (0.21 * W, 0.11), (-0.21 * W, 0.11), (-0.31 * W, 0.0)], 0.03, 'xz', (0, 0.865, -0.03), 'frame', bev=0.006), 'frame'))
    F.append(W_(prism(pre + 'diaph', [(-0.16, -0.12), (0.16, -0.12), (0.19, 0.0), (0.12, 0.12), (-0.12, 0.12), (-0.19, 0.0)], 0.02, 'xz', (0, 0.47, -0.02), 'frame', bev=0.005), 'dark'))
    # ---- clavicle yoke: I-beam with lightening holes, shoulder drums + gear ring, pinion motor
    for sx in (1, -1):
        cl = prism(pre + 'clav', mx([(0.08, 0.835), (0.4, 0.705), (0.45, 0.705), (0.45, 0.8), (0.4, 0.835), (0.1, 0.925)], sx), 0.06 * k, 'xy', (0, 0, -0.02), 'frame', bev=0.006)
        for (hx, hy, hr) in ((0.19, 0.835, 0.026), (0.3, 0.79, 0.022)):
            ct = K.cyl(pre + 'hole', hr, 0.3, (sx * hx, hy, -0.02), 'z', 'frame', None, 12)
            K.cut(cl, ct)
        F.append(W_(cl, 'frame'))
        F.append(W_(cylAB(pre + 'clt', (sx * 0.07, 0.9, -0.07), (sx * 0.42, 0.82, -0.06), 0.022 * k, 'frame', 8), 'frame'))
        x0 = 0.37 if sx > 0 else -0.52
        F.append(W_(lathe(pre + 'sdrum', [(0.0, 0.0), (0.09 * k, 0.0), (0.102 * k, 0.015), (0.102 * k, 0.135), (0.09 * k, 0.15), (0.0, 0.15)], 14, (x0, SH[1], 0.0), 'x', 'frame'), 'frame'))
        R.append(W_(gear(pre + 'sgear', 0.112 * k, 14, 0.028, (sx * 0.535, SH[1], 0.0), 'x', 'rod', tooth=0.018), 'steel'))
        # pinion motor behind / above the drum, meshing with the ring gear
        pc = (SH[1] + 0.088 * k, -0.075 * k)
        R.append(W_(gear(pre + 'pin', 0.045, 8, 0.03, (sx * 0.535, pc[0], pc[1]), 'x', 'rod', tooth=0.014, phase=0.2), 'steel'))
        F.append(W_(lathe(pre + 'mot', [(0.0, 0.0), (0.036, 0.0), (0.04, 0.01), (0.04, 0.11), (0.03, 0.125), (0.0, 0.125)], 8, (0.4 if sx > 0 else -0.525, pc[0], pc[1]), 'x', 'frame'), 'dark'))
        # lift ram: rib flank -> yoke above the arm socket; waist ram: waist -> cage flank
        lr = ram(pre + 'lram', (sx * cw * 0.4, 0.52, 0.1), (sx * 0.44, 0.84, 0.06), 0.022 * k)
        wr = ram(pre + 'wram', (sx * 0.12 * k, 0.09, 0.06), (sx * cw * 0.36, 0.49, 0.09), 0.025 * k)
        for p in lr + wr:
            (R if p.data.materials[0].name.startswith('rod') else F).append(p)
    # ---- neck column + bearing ring + neck rams
    F.append(W_(lathe(pre + 'neck', [(0.0, 0.0), (0.075 * k, 0.0), (0.07 * k, 0.1), (0.058 * k, 0.13), (0.0, 0.13)], 10, (0, 0.85, -0.01), 'y', 'frame'), 'frame'))
    R.append(W_(lathe(pre + 'nring', [(0.07, 0.0), (0.095, 0.004), (0.095, 0.022), (0.07, 0.026)], 14, (0, 0.89, -0.01), 'y', 'rod', bev=0), 'steel'))
    for sx in (1, -1):
        for p in ram(pre + 'nram', (sx * 0.12, 0.84, -0.07), (sx * 0.06, 0.96, -0.04), 0.014, lugs=False):
            (R if p.data.materials[0].name.startswith('rod') else F).append(p)
    # ---- back mount bracket + connector to the spine
    F.append(W_(boxr(pre + 'bmount', (0.22, 0.22, 0.04), (BACK[0], BACK[1], -0.27), 'frame', bev=0.008), 'frame'))
    F.append(W_(boxr(pre + 'bconn', (0.06, 0.06, 0.09), (0, BACK[1], -0.215), 'frame', bev=0.004), 'dark'))
    # ---- alternator on the right flank, belt-driven from the waist hub (industrial salvage)
    ac = (-0.19 * W, 0.23, -0.1)
    alt = lathe(pre + 'alt', [(0.0, -0.06), (0.05, -0.06), (0.058, -0.045), (0.058, 0.045), (0.05, 0.06), (0.0, 0.06)], 12, ac, 'y', 'frame')
    F.append(W_(alt, 'frame'))
    for dy in (-0.022, 0.022):
        F.append(W_(lathe(pre + 'fin', [(0.055, -0.006), (0.068, -0.006), (0.068, 0.006), (0.055, 0.006)], 10, (ac[0], ac[1] + dy, ac[2]), 'y', 'frame', bev=0), 'dark'))
    R.append(W_(lathe(pre + 'pul', [(0.0, -0.012), (0.03, -0.012), (0.034, 0.0), (0.03, 0.012), (0.0, 0.012)], 12, (ac[0], 0.155, ac[2]), 'y', 'rod', bev=0), 'steel'))
    hubc = (0.0, 0.155, -0.02)
    belt = []
    for j in range(16):
        a = 2 * PI * j / 16
        # loop around both pulleys (convex hull of two circles, approximated)
        if math.cos(a) * (hubc[0] - ac[0]) + math.sin(a) * (hubc[2] - ac[2]) > 0:
            c, r = hubc, 0.1 * k
        else:
            c, r = (ac[0], 0.155, ac[2]), 0.036
        belt.append((c[0] + math.cos(a) * r, 0.155, c[2] + math.sin(a) * r))
    F.append(W_(sweep(pre + 'belt', belt, 0.008, 0.016, 'frame', up=(0, 1, 0), smooth=1, closed=True), 'hose'))
    # bracket for the alternator to the spine
    F.append(W_(sweep(pre + 'altb', [(ac[0], ac[1] + 0.05, ac[2] - 0.03), (ac[0] * 0.5, 0.3, -0.16), (0, 0.32, -0.16)], 0.025, 0.01, 'frame', up=(0, 0, 1), smooth=1), 'frame'))
    # ---- hoses / cables (dark rubber)
    hs = [([(0.1, 0.22, -0.12), (cw / 2 + 0.05, 0.5, -0.05), (0.42, 0.76, 0.07)], 0.019),
          ([(-0.09, 0.44, 0.22), (-0.2, 0.52, 0.15), (-cw / 2 - 0.02, 0.66, 0.1), (-0.36, 0.8, 0.05)], 0.016),
          ([(0.04, 0.86, -0.13), (0.17, 0.7, -0.21), (0.12, 0.3, -0.17)], 0.014)]
    for pts, r in hs:
        F.append(hose(pre + 'hose', pts, r))
    return F, R


def W_(o, kind):
    return wear(o, kind)


def core_cradle(kd, pre):
    """Open scrap cradle: cut pipe cup, gapped strap clamp ring + tensioner, struts to the cage;
    built-in core cell + bare glowing conduits (one 'core' object, origin = the cell)."""
    k, cw = kd['k'], kd['cw']
    cx, cy, cz = CORE
    F = []
    F.append(W_(lathe(pre + 'cup', [(0.128, 0.13), (0.146, 0.13), (0.146, 0.225), (0.128, 0.225)], 14, (cx, cy, 0.0), 'z', 'frame', bev=0.003), 'frame'))
    F.append(W_(lathe(pre + 'cupb', [(0.0, 0.115), (0.146, 0.115), (0.146, 0.132), (0.0, 0.132)], 12, (cx, cy, 0.0), 'z', 'frame', bev=0), 'dark'))
    ring = []
    for j in range(17):
        a = 0.45 + (2 * PI - 0.9) * j / 16 - PI / 2
        ring.append((cx + math.cos(a) * 0.138, cy + math.sin(a) * 0.138, 0.245))
    F.append(W_(sweep(pre + 'clamp', ring, 0.012, 0.034, 'frame', up=(0, 0, 1), smooth=1), 'frame'))
    # tensioner lugs + bolt at the gap (bottom)
    for sx in (1, -1):
        a = -PI / 2 + sx * 0.45
        F.append(W_(boxr(pre + 'tl', (0.028, 0.03, 0.034), (cx + math.cos(a) * 0.15, cy + math.sin(a) * 0.15, 0.245), 'frame', bev=0.003, seg=1), 'frame'))
    F.append(W_(cylAB(pre + 'tb', (-0.08, cy - 0.142, 0.245), (0.08, cy - 0.142, 0.245), 0.009, 'frame', 6, bev=0), 'steel'))
    for a in (0.55, 2.45, 4.25):
        p0 = (cx + math.cos(a) * 0.14, cy + math.sin(a) * 0.14, 0.24)
        p1 = (math.cos(a) * cw * 0.4, cy + math.sin(a) * 0.2 + 0.07, 0.04)
        F.append(W_(sweep(pre + 'strut', [p0, ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 + 0.01, 0.16), p1], 0.024, 0.008, 'frame', up=(0, 0, 1), smooth=2), 'frame'))
    # core cell + conduits (core glow)
    cell = lathe(pre + 'cell', [(0.0, -0.03), (0.068, -0.03), (0.078, -0.015), (0.078, 0.015), (0.06, 0.032), (0.0, 0.036)], 14, (cx, cy, 0.18), 'z', 'core', bev=0)
    cond = [tube(pre + 'cnd', [(0.05, cy + 0.1, 0.19), (0.12, 0.62, 0.1), (0.28, 0.7, 0.03), (0.42, 0.75, 0.0)], 0.011, 'core', 2, 5),
            tube(pre + 'cnd', [(-0.06, cy - 0.1, 0.19), (-0.1, 0.25, 0.06), (-0.04, 0.13, -0.04)], 0.01, 'core', 2, 5),
            tube(pre + 'cnd', [(-0.04, cy + 0.11, 0.18), (-0.1, 0.62, 0.12), (-0.05, 0.8, 0.08)], 0.008, 'core', 2, 5)]
    for o in [cell] + cond:
        wear(o, 'chrome')
    core = J([cell] + cond, 'corecell_' + pre)
    K.set_origin(core, (cx, cy, 0.18))
    return F, core


# ================================================================== torso armour
def torso_armour(kd, pre, seg):
    W, D, k = kd['W'], kd['D'], kd['k']
    zf = 0.25 * D + 0.05
    czf = CORE[2] + 0.06
    out = []
    # ---- chest.L: car-door panel folded back round the flank + a skewed lower sheet welded on
    a_out = sw([(0.06, 0.6), (0.065, 0.84), (0.27, 0.862), (0.3, 0.935), (0.385, 0.925), (0.44, 0.87), (0.475, 0.76), (0.45, 0.66),
                (0.38, 0.59), (0.24, 0.56), (0.14, 0.572), (0.12, 0.606), (0.09, 0.588)], W)
    fx = 0.37 * W
    Sa = plane_front(zf + 0.02, ax=-0.16, ay=0.04, cx=0.06, cy=0.75, fold=[((fx, 0.5), (-0.05, -1.0), 0.95)])
    main = W_(sheet(pre + 'cLa', a_out, Sa, 0.012, 'armor', folds=[((fx, 0.5), (-0.05, -1.0))], cuts=0, out=(0, 0.2, 1)), 'paint')
    # window channel (rolled rubber-lined sill + pillar edge), pressed body line, door handle
    up = lambda x, y, dz=0.012: (lambda q: (q[0], q[1], q[2] + dz))(Sa(x, y))
    sill = W_(sweep(pre + 'sill', [up(0.07 * W, 0.842), up(0.17 * W, 0.852), up(0.265 * W, 0.86), up(0.285 * W, 0.9), up(0.3 * W, 0.93)], 0.018, 0.016, 'armor2', up=(0, 0, 1), smooth=1), 'bare')
    crease = W_(sweep(pre + 'crs', [up(0.075 * W, 0.722, 0.006), up(0.2 * W, 0.728, 0.006), up(0.35 * W, 0.735, 0.004)], 0.014, 0.008, 'armor', up=(0, 0, 1), smooth=1), 'paint')
    hq = up(0.3 * W, 0.8, 0.008)
    handle = W_(boxr(pre + 'hdl', (0.07, 0.018, 0.018), hq, 'armor2', rot=(0, -0.16, 0), bev=0.005), 'bare')
    Sb = plane_front(zf + 0.045, ax=-0.2, ay=0.14, cx=0.12, cy=0.6)
    low = W_(sheet(pre + 'cLb', sw([(0.12, 0.552), (0.4, 0.602), (0.415, 0.712), (0.3, 0.705), (0.17, 0.69)], W), Sb, 0.01, 'armor2', cuts=0, out=(0, 0, 1)), 'bare')
    bead = W_(tube(pre + 'bead', [Sb(0.17 * W, 0.692), Sb(0.3 * W, 0.707), Sb(0.4 * W, 0.712)], 0.0065, 'armor2', 4, 5), 'burn')
    side = W_(sheet(pre + 'cLs', [(-0.19, 0.56), (0.02, 0.585), (0.05, 0.86), (-0.17, 0.885)], plane_side(0.43 * W, 1, az=0.06), 0.012, 'armor', cuts=0, out=(1, 0, 0)), 'paint')
    rv = [rivet(pre + 'rv', Sa(x * W, y), (0, 0, 1), 0.011, 'armor') for (x, y) in ((0.09, 0.82), (0.36, 0.9), (0.42, 0.7))]
    for r in rv:
        W_(r, 'bare')
    main = J([main, sill, crease, handle], pre + 'cLm')
    out.append(plate_obj([main, low, bead, side] + rv, 'chest.L', 'chest', 'torso', 0, (0.26 * W, 0.75, zf), seg))

    # ---- chest.R: rusty fender wrapped round the outer front corner (rolled wheel-arch lip) + a
    # faded pec patch + a small riveted repair sheet
    Rf = 0.38 * W
    cf = (-0.06 * W, 0.79, -0.08)
    s0, s1 = -1.55, -0.42
    bot = [(s0 + (s1 - s0) * t, -0.2 + 0.07 * math.sin(PI * t)) for t in [i / 8 for i in range(9)]]
    topl = [(s0 + (s1 - s0) * t, 0.12 + 0.012 * math.sin(t * 9) - 0.03 * t) for t in [i / 8 for i in range(9)]]
    flare = lambda u, v: 0.03 * (1 - u) ** 2
    fen = W_(cylpatch(pre + 'cRf', cf, Rf, 'y', bot, topl, 0.012, 'rust', 3, 10, offf=flare), 'rust')
    lip = W_(tube(pre + 'lip', [(cf[0] + (Rf + 0.035) * math.sin(a_), cf[1] + t_, cf[2] + (Rf + 0.035) * math.cos(a_)) for (a_, t_) in bot], 0.009, 'rust', 1, 4), 'rust')
    Sp = plane_front(zf + 0.0, ax=0.14, ay=0.03, cx=-0.06, cy=0.8)
    pec = W_(sheet(pre + 'cRp', sw([(-0.06, 0.7), (-0.06, 0.91), (-0.17, 0.94), (-0.27, 0.93), (-0.3, 0.86), (-0.26, 0.72)], W), Sp, 0.012, 'armor', cuts=0, out=(0, 0, 1)), 'blue')
    Sr = plane_front(zf + 0.03, ax=0.2, ay=-0.1, cx=-0.1, cy=0.78)
    rep = W_(sheet(pre + 'cRr', [(-0.1, 0.72), (-0.235, 0.705), (-0.245, 0.835), (-0.115, 0.85)], Sr, 0.009, 'armor', cuts=0, out=(0, 0, 1)), 'yellow')
    rv = [W_(rivet(pre + 'rv', Sr(x, y), (0, 0, 1), 0.01, 'armor'), 'bare') for (x, y) in ((-0.115, 0.735), (-0.225, 0.72), (-0.23, 0.82), (-0.125, 0.832))]
    out.append(plate_obj([fen, lip, pec, rep] + rv, 'chest.R', 'chest', 'torso', 0, (-0.26 * W, 0.75, zf), seg))

    # ---- core guards (slots exist on every lower body; the player starts with them EMPTY)
    # guard.L: crooked folded sheet tacked BESIDE the core (notch: the core still shows)
    Sg = plane_front(czf, ax=-0.3, ay=0.06, cx=0.13, cy=0.42, fold=[((0.215, 0.3), (-0.12, -1.0), 1.5)])
    gl = W_(sheet(pre + 'gL', [(0.03, 0.49), (0.07, 0.585), (0.235, 0.572), (0.262, 0.36), (0.18, 0.268), (0.1, 0.29), (0.112, 0.43)], Sg, 0.012, 'rust',
                  folds=[((0.215, 0.3), (-0.12, -1.0))], cuts=1, out=(0, 0, 1)), 'rusty')
    tw = [W_(tube(pre + 'tack', [Sg(x - 0.012, y), Sg(x + 0.012, y + 0.004)], 0.009, 'rust', 2, 5), 'burn') for (x, y) in ((0.08, 0.56), (0.21, 0.55), (0.19, 0.29))]
    out.append(plate_obj([gl] + tw, 'guard.L', 'chest', 'torso', 1, (0.13, CORE[1], czf), seg))
    # guard.R: small riveted patch high on the right + a bent strap bar down past the core
    Sq = plane_front(czf + 0.005, ax=0.25, ay=-0.08, cx=-0.13, cy=0.52)
    gr = W_(sheet(pre + 'gR', [(-0.05, 0.47), (-0.06, 0.585), (-0.212, 0.572), (-0.2, 0.452), (-0.13, 0.44)], Sq, 0.011, 'armor', cuts=0, out=(0, 0, 1)), 'green')
    strap = W_(sweep(pre + 'strap', [(-0.1, 0.55, czf + 0.012), (-0.15, 0.42, czf + 0.0), (-0.165, 0.33, czf - 0.02), (-0.17, 0.272, czf - 0.03)], 0.026, 0.008, 'armor', up=(0, 0, 1), smooth=2), 'rusty')
    rv = [W_(rivet(pre + 'rv', Sq(x, y), (0, 0, 1), 0.011, 'armor'), 'bare') for (x, y) in ((-0.075, 0.56), (-0.19, 0.555), (-0.185, 0.47))]
    rv.append(W_(rivet(pre + 'rv', (-0.17, 0.285, czf - 0.026), (0, 0, 1), 0.012, 'armor'), 'bare'))
    out.append(plate_obj([gr, strap] + rv, 'guard.R', 'chest', 'torso', 2, (-0.13, CORE[1] + 0.04, czf), seg))

    # ---- collar: bent gorget behind the neck, a tilted chin sheet, a pipe ring
    Rc = 0.2 * W ** 0.5
    aa = [1.75 + (2 * PI - 3.5) * t / 8 for t in range(9)]
    co = [(a_, 0.872 + 0.01 * math.sin(a_ * 5)) for a_ in aa]
    ci = [(a_, 0.975 + 0.015 * math.sin(a_ * 3) + (0.02 if 2.6 < a_ < 3.6 else 0.0)) for a_ in aa]
    gor = W_(cylpatch(pre + 'col', (0, 0, -0.03), Rc, 'y', co, ci, 0.012, 'armor2', 2, 10, offf=lambda u, v: 0.035 * u), 'bare')
    Sn = plane_front(0.15, ax=0.0, ay=-0.55, cx=0.0, cy=0.86)
    chin = W_(sheet(pre + 'colf', [(-0.17 * W, 0.845), (0.14 * W, 0.835), (0.17 * W, 0.885), (0.05, 0.9), (-0.12 * W, 0.898)], Sn, 0.011, 'armor2', cuts=0, out=(0, 0.5, 1)), 'yellow')
    pr = W_(lathe(pre + 'pring', [(0.165 + 0.022 * math.cos(a), 0.022 * math.sin(a)) for a in [2 * PI * j / 6 for j in range(6)]], 12, (0, 0.985, -0.02), 'y', 'armor2', bev=0), 'rusty')
    out.append(plate_obj([gor, chin, pr], 'collar', 'chestOuter', 'torso', 1, (0, 0.95, -0.02), seg))

    # ---- back: curved sheet with creases + an overlapping repair sheet, strapped gas bottle, exhaust
    zb = -0.31 * D
    Sb2 = lambda u, v: (u, v, zb + 0.06 + max(0.0, abs(u) - 0.2 * W) * 0.75 - 0.03 * (v - 0.72))
    bk = W_(sheet(pre + 'bk', sw([(-0.3, 0.52), (0.3, 0.52), (0.38, 0.8), (0.31, 0.93), (0.05, 0.945), (-0.3, 0.93), (-0.38, 0.8)], W), Sb2, 0.013, 'armor',
                  folds=[((0.2 * W, 0.0), (0.0, 1.0)), ((-0.2 * W, 0.0), (0.0, 1.0))], cuts=1, out=(0, 0, -1)), 'green')
    Sb3 = lambda u, v: (u, v, zb + 0.035 + 0.06 * (u + 0.2) * 0.3 - 0.02 * (v - 0.7))
    bk2 = W_(sheet(pre + 'bk2', [(-0.34 * W, 0.615), (-0.06, 0.6), (-0.045, 0.84), (-0.3 * W, 0.862)], Sb3, 0.01, 'armor', cuts=0, out=(0, 0, -1)), 'yellow')
    gx, gy, gz = 0.22 * W, 0.71, zb - 0.025
    bottle = W_(lathe(pre + 'gas', [(0.0, -0.2), (0.06, -0.2), (0.08, -0.16), (0.08, 0.15), (0.06, 0.2), (0.025, 0.215), (0.0, 0.215)], 12, (gx, gy, gz), 'y', 'rust'), 'rust')
    valve = W_(lathe(pre + 'gv', [(0.0, 0.0), (0.018, 0.0), (0.018, 0.04), (0.03, 0.045), (0.03, 0.055), (0.0, 0.055)], 8, (gx, gy + 0.21, gz), 'y', 'rust', bev=0), 'bare')
    straps = [W_(sweep(pre + 'gst', [(gx + math.cos(a) * 0.088, gy + dy, gz + math.sin(a) * 0.088) for a in [2 * PI * j / 9 for j in range(9)]], 0.006, 0.026, 'armor', up=(0, 1, 0), smooth=1, closed=True), 'bare') for dy in (-0.1, 0.09)]
    ex = W_(tube(pre + 'exh', [(-0.13 * W, 0.6, zb + 0.0), (-0.2 * W, 0.78, zb - 0.07), (-0.2 * W, 0.98, zb - 0.07), (-0.17 * W, 1.12, zb - 0.04)], 0.03, 'rust', 3, 7), 'rust')
    tip = W_(lathe(pre + 'ext', [(0.026, 0.0), (0.034, 0.0), (0.046, 0.07), (0.038, 0.07)], 10, (-0.17 * W, 1.11, zb - 0.04), 'y', 'rust', bev=0), 'rust')
    out.append(plate_obj([bk, bk2, bottle, valve, ex, tip] + straps, 'back', 'back', 'back', 0, (0, 0.71, zb), seg))

    # ---- shoulder.L: half oil drum over the joint (rolled hoops + rims), lower lame, yoke bracket
    ps = kd['ps']
    d = kd['padD']
    Rd = 0.23 * ps
    jx, jy = SH[0], SH[1]
    cxd, cyd = jx + 0.05, jy + 0.03
    prof = []
    hs = [-d / 2, -d / 2 + 0.014, -0.3 * d, 0.3 * d, d / 2 - 0.014, d / 2]
    rs = [Rd + 0.012, Rd + 0.006, Rd + 0.014, Rd + 0.014, Rd + 0.006, Rd + 0.012]
    for h, r in zip(hs, rs):
        prof.append((r, h))
    for h in hs[::-1]:
        prof.append((Rd - 0.01, h))
    drum = W_(lathe(pre + 'drum', prof, 12, (cxd, cyd, 0.0), 'z', 'rust', bev=0.002, arc=(-0.55, 2.45)), 'rust')
    lame = W_(lathe(pre + 'dlam', [(Rd * 0.92, -d * 0.43), (Rd * 0.92 + 0.012, -d * 0.43), (Rd * 0.92 + 0.012, d * 0.43), (Rd * 0.92, d * 0.43)], 10, (cxd + 0.04, cyd - 0.11, 0.0), 'z', 'armor', bev=0.003, arc=(-1.15, 0.45)), 'paint')
    brk = W_(boxr(pre + 'dbr', (0.12, 0.045, 0.16), (jx - 0.12, jy + Rd * 0.72, 0), 'armor', rot=(0, 0, 0.35), bev=0.006), 'bare')
    L = [drum, lame, brk]
    if kd['k'] > 1.05:
        L.append(W_(lathe(pre + 'dlam2', [(Rd * 0.84, -d * 0.4), (Rd * 0.84 + 0.012, -d * 0.4), (Rd * 0.84 + 0.012, d * 0.4), (Rd * 0.84, d * 0.4)], 8, (cxd + 0.07, cyd - 0.2, 0.0), 'z', 'armor', bev=0.003, arc=(-1.4, 0.0)), 'bare'))
    out.append(plate_obj(L, 'shoulder.L', 'shoulder', 'torso', 0, (jx + 0.06, jy + 0.12, 0), seg))

    # ---- shoulder.R: shingled bent sheets cascading down the outside (upper overlaps lower)
    sh = []
    LM = [(0.235, 1.05, 2.35, 1.0, 'paint'), (0.22, 1.85, 2.95, 0.92, 'bare'), (0.205, 2.5, 3.5, 0.84, 'blue')]
    if kd['k'] > 1.05:
        LM.append((0.19, 3.0, 3.9, 0.78, 'paint'))
    for i, (r, a0, a1, s, kind) in enumerate(LM):
        r *= ps
        dd = d * s
        Lp = [(a0, -dd / 2), (a0, dd / 2)]
        Rp = [(a1 + 0.08 * ((j * 3 + i) % 3 - 1), -dd / 2 + dd * j / 4) for j in range(5)]
        sh.append(W_(cylpatch(pre + 'sR%d' % i, (-jx - 0.02, jy - 0.01 * i, 0.02 * (i - 1)), r, 'z', Lp, Rp, 0.012, 'armor', 4, 4), kind))
    rv = [W_(rivet(pre + 'rv', (-jx - 0.02 + math.cos(1.3) * 0.236 * ps, jy + math.sin(1.3) * 0.236 * ps, z), (math.cos(1.3), math.sin(1.3), 0), 0.012, 'armor'), 'bare') for z in (-0.16, 0.16)]
    out.append(plate_obj(sh + rv, 'shoulder.R', 'shoulder', 'torso', 1, (-jx - 0.06, jy + 0.12, 0), seg))

    # ---- abdomen: three overlapping curved lames + a rusty side plate
    lam = []
    za = 0.2 * D
    for i, (y0, y1, rot, kind) in enumerate([(0.3, 0.385, 0.05, 'paint'), (0.205, 0.29, -0.04, 'bare'), (0.12, 0.195, 0.03, 'paint')]):
        Ra = 0.26
        Sl = xform_surf(cyl_surf((0, 0, za + 0.015 * (2 - i) - Ra), Ra, 'y', 0.0), (0.12, 0, rot))
        hw = (0.155 - 0.02 * (2 - i) * 0) * W
        o = [(-hw * 1.0, y0), (hw, y0 + 0.008), (hw * 0.92, y1), (-hw * 0.9, y1 - 0.006)]
        lam.append(W_(sheet(pre + 'ab%d' % i, [(Ra * math.asin(max(-0.95, min(0.95, x / Ra))), y) for (x, y) in o], Sl, 0.011, 'armor2', cuts=1, out=(0, 0, 1)), kind))
    lam.append(W_(sheet(pre + 'abs', [(-0.1, 0.17), (0.12, 0.18), (0.1, 0.39), (-0.11, 0.37)], plane_side(-0.175 * W, -1, az=0.1), 0.011, 'armor2', cuts=0, out=(-1, 0, 0)), 'rusty'))
    out.append(plate_obj(lam, 'abdomen', 'pelvis', 'torso', 1, (0, 0.28, 0.06), seg))

    # ---- skirt (std / heavy): two mismatched sheets hanging off the waist
    if kd['skirt']:
        zk = 0.62 * D * 0.36
        s1 = W_(sheet(pre + 'sk1', [(0.0, -0.06), (0.2, -0.05), (0.215, 0.13), (0.01, 0.142)], plane_front(zk + 0.01, ax=-0.22, ay=0.25, cx=0.1, cy=0.04), 0.012, 'armor', cuts=0, out=(0, 0, 1)), 'paint')
        s2 = W_(sheet(pre + 'sk2', [(-0.025, -0.025), (-0.21, -0.035), (-0.2, 0.13), (-0.02, 0.14)], plane_front(zk, ax=0.18, ay=0.22, cx=-0.1, cy=0.04), 0.012, 'armor', cuts=0, out=(0, 0, 1)), 'rusty')
        hk = [W_(cylAB(pre + 'skh', (sx * 0.11, 0.15, zk + 0.03), (sx * 0.11, 0.22, zk - 0.0), 0.008, 'armor', 6, bev=0), 'bare') for sx in (1, -1)]
        out.append(plate_obj([s1, s2] + hk, 'skirt', 'pelvis', 'torso', 0, (0, 0.04, 0.14), seg))
    return out


def build_torso(kind):
    kd = KINDS[kind]
    seg = K.segment('torso_' + kind)
    pre = kind[0] + '_'
    F, R = torso_frame(kd, pre)
    CF, core = core_cradle(kd, pre)
    frame = J(F + CF, 'frame_' + kind)
    rod = J(R, 'rod_' + kind, 'steel')
    for o in (frame, rod, core):
        parent_local(o, seg)
    torso_armour(kd, pre, seg)
    for nm, at in (('core', CORE), ('back', BACK), ('neck', HEAD)):
        K.node(nm, at, seg)
    return seg


# ================================================================== heads
def eyes_node(seg, at, objs):
    e = K.node('eyes', at, seg)
    o = J(objs, 'eyes_' + seg.name, 'chrome')
    w = o.matrix_world.copy()
    o.parent = e
    o.matrix_parent_inverse = Matrix.Identity(4)
    o.matrix_basis = Matrix.Translation(-G(*at)) @ w
    return e


def lensD(name, at, r, d=0.016, flat=0.4, seg=10):
    """D-shaped lens facing +Z (round top, flat bottom)."""
    a = math.asin(flat)
    pts = []
    for i in range(seg + 1):
        t = -a + (PI + 2 * a) * i / seg
        pts.append((at[0] + math.cos(t) * r, at[1] + math.sin(t) * r + r * flat * 0.3))
    o = prism(name, [(x - at[0], y - at[1]) for (x, y) in pts], d, 'xy', at, 'eye', bev=0)
    return o


def neck_parts(p, r=0.07, h=0.12):
    return [W_(lathe(p + 'nk', [(0.0, 0.0), (r * 1.2, 0.0), (r * 1.12, 0.03), (r, h), (0.0, h)], 10, (0, 0, 0), 'y', 'frame', bev=0), 'frame'),
            W_(lathe(p + 'nr', [(r * 1.15, 0.0), (r * 1.32, 0.004), (r * 1.32, 0.024), (r * 1.15, 0.028)], 12, (0, h * 0.42, 0), 'y', 'frame', bev=0), 'steel')]


def head_frame(seg, parts):
    fr = J(parts, 'frame_' + seg.name)
    parent_local(fr, seg)
    return fr


def head_worker():
    """Player / scrapper: friendly binocular sensor block. Chamfered skull block with two protruding
    lens barrels (deep tubes, steel bezels, D lenses recessed inside), geared ear drums, rear hose.
    head.helm = sloped roof sheet folded over the brow, brow ledge, rear vent box, welded roof patch,
    bent whip antenna. head.jaw = cheek sheets + chin wedge."""
    seg = K.segment('head_worker')
    p = 'hk_'
    fr = neck_parts(p)
    blk = prism(p + 'blk', [(-0.15, 0.12), (0.15, 0.12), (0.162, 0.29), (0.125, 0.35), (-0.125, 0.35), (-0.162, 0.29)], 0.25, 'xy', (0, 0, -0.005), 'frame', bev=0.014, seg=2)
    fr.append(W_(blk, 'frame'))
    for sx in (1, -1):
        c = (sx * 0.075, 0.25)
        fr.append(W_(lathe(p + 'bar', [(0.056, 0.1), (0.072, 0.1), (0.074, 0.165), (0.056, 0.172)], 12, (c[0], c[1], 0.0), 'z', 'frame', bev=0), 'frame'))
        fr.append(W_(lathe(p + 'bez', [(0.058, 0.165), (0.082, 0.165), (0.082, 0.18), (0.06, 0.18)], 14, (c[0], c[1], 0.0), 'z', 'frame', bev=0), 'steel'))
        fr.append(W_(lathe(p + 'well', [(0.0, 0.118), (0.058, 0.118), (0.058, 0.13), (0.0, 0.13)], 12, (c[0], c[1], 0.0), 'z', 'frame', bev=0), 'dark'))
        # ear drum + gear
        fr.append(W_(lathe(p + 'ear', [(0.0, 0.0), (0.054, 0.0), (0.054, 0.04), (0.044, 0.05), (0.0, 0.05)], 10, (0.16 if sx > 0 else -0.21, 0.21, -0.05), 'x', 'frame'), 'frame'))
        fr.append(W_(gear(p + 'eg', 0.05, 9, 0.016, (sx * 0.213, 0.21, -0.05), 'x', 'frame', tooth=0.012), 'steel'))
    fr.append(W_(boxr(p + 'brg', (0.05, 0.036, 0.04), (0, 0.25, 0.145), 'frame', bev=0.004, seg=1), 'dark'))
    fr.append(hose(p + 'hs', [(0.1, 0.16, -0.12), (0.16, 0.06, -0.14), (0.1, -0.03, -0.1)], 0.016))
    fr.append(hose(p + 'hs2', [(-0.08, 0.14, -0.13), (-0.13, 0.05, -0.12), (-0.07, -0.02, -0.09)], 0.011))
    head_frame(seg, fr)
    ey = [lensD(p + 'l' + str(sx), (sx * 0.075, 0.25, 0.155), 0.05, 0.014, 0.4) for sx in (1, -1)]
    eyes_node(seg, (0, 0.25, 0.157), ey)
    # helm: sloped roof sheet folded down over the brow
    Sr = lambda u, v: (u, 0.385 - 0.3 * max(0.0, v - 0.05) + 0.03 * max(0.0, 1 - (u / 0.18) ** 2) - 0.08 * max(0.0, -v - 0.08), v)
    roof = W_(sheet(p + 'roof', [(-0.17, -0.17), (0.1, -0.19), (0.175, -0.15), (0.18, 0.17), (0.13, 0.215), (-0.15, 0.205), (-0.175, 0.13)], Sr, 0.012, 'armor2',
                    folds=[((0.0, 0.05), (1.0, 0.0)), ((0.0, -0.08), (-1.0, 0.0))], cuts=1, out=(0, 1, 0.3)), 'bare')
    Sb = lambda u, v: (u, 0.352 - 0.42 * (v - 0.14), v)
    brow = W_(sheet(p + 'brow', [(-0.2, 0.12), (0.19, 0.115), (0.2, 0.24), (-0.18, 0.25)], Sb, 0.014, 'armor', cuts=0, out=(0, 1, 1)), 'paint')
    vent = W_(boxr(p + 'vent', (0.26, 0.11, 0.07), (0, 0.32, -0.205), 'armor2', bev=0.008), 'bare')
    lv = [W_(boxr(p + 'lv', (0.2, 0.014, 0.022), (0, 0.29 + i * 0.03, -0.243), 'armor2', rot=(0.5, 0, 0), bev=0), 'rusty') for i in range(3)]
    patchp = W_(sheet(p + 'rp', [(0.02, -0.06), (0.17, -0.08), (0.18, 0.05), (0.04, 0.06)], lambda u, v: (u, Sr(u, v)[1] + 0.012, v), 0.008, 'armor2', cuts=0, out=(0, 1, 0)), 'rusty')
    bead = W_(tube(p + 'bd', [(0.03, Sr(0.03, 0.06)[1] + 0.016, 0.06), (0.1, Sr(0.1, 0.055)[1] + 0.016, 0.055), (0.175, Sr(0.175, 0.05)[1] + 0.016, 0.05)], 0.005, 'armor2', 3, 5), 'burn')
    ant = W_(tube(p + 'ant', [(0.14, 0.42, -0.14), (0.15, 0.56, -0.16), (0.19, 0.72, -0.15)], 0.007, 'armor2', 4, 5), 'bare')
    lamp = W_(boxr(p + 'lmp', (0.08, 0.055, 0.07), (-0.15, 0.43, 0.09), 'armor2', rot=(0.2, 0, 0), bev=0.008), 'bare')
    hel = J([roof, brow, vent, patchp, bead, ant, lamp] + lv, 'head.helm')
    K.set_origin(hel, (0, 0.4, 0))
    K.plate(hel, 'head.helm', 'headOuter', 'head', 1)
    parent_local(hel, seg)
    # jaw: cheek sheets + chin wedge
    ch = []
    for sx in (1, -1):
        ch.append(W_(sheet(p + 'chk', [(0.0, 0.1), (0.12, 0.08), (0.16, 0.19), (0.1, 0.25), (0.01, 0.26)], plane_side(0.168, sx, az=0.12, cz=0.0), 0.012, 'armor', cuts=0, out=(sx, 0, 0)), 'paint'))
    ch.append(W_(prism(p + 'chin', [(-0.04, 0.0), (0.1, 0.0), (0.15, 0.055), (-0.04, 0.09)], 0.22, 'zy', (0, 0.06, 0.1), 'armor', bev=0.008), 'paint'))
    jaw = J(ch, 'head.jaw')
    K.set_origin(jaw, (0, 0.16, 0.08))
    K.plate(jaw, 'head.jaw', 'headOuter', 'head', 0)
    parent_local(jaw, seg)
    return seg


def head_plate(seg, objs, id, order, pivot):
    o = J(objs, id, 'paint')
    K.set_origin(o, pivot)
    K.plate(o, id, 'headOuter', 'head', order)
    parent_local(o, seg)
    return o


def rotated(o, at, rx=0.0, ry=0.0):
    """Rotate a freshly built (origin-centred) object about game X / Y, move it to `at`, bake."""
    o.matrix_world = Matrix.Translation(G(*at)) @ K.GR(rx, ry, 0.0)
    bake_xform(o)
    return o


def head_raider():
    """Raider: low forward wedge skull with a ram prow, red slash visor in a recessed face slot, swept
    red blades + saw ridge along the crest, side range-finder tube; split mandible jaw."""
    seg = K.segment('head_raider')
    p = 'hr_'
    fr = neck_parts(p, 0.06, 0.08)
    fr.append(W_(prism(p + 'blk', [(-0.1, 0.07), (0.1, 0.07), (0.11, 0.17), (-0.11, 0.19)], 0.26, 'xy', (0, 0, 0.03), 'frame', bev=0.01), 'frame'))
    fr.append(W_(boxr(p + 'slot', (0.17, 0.065, 0.1), (0, 0.142, 0.17), 'frame', bev=0.008), 'dark'))
    fr.append(W_(cylAB(p + 'hg', (-0.12, 0.12, -0.06), (0.12, 0.12, -0.06), 0.035, 'frame', 10), 'frame'))
    fr.append(hose(p + 'hs', [(0.07, 0.06, -0.09), (0.12, 0.0, -0.1), (0.08, -0.04, -0.06)], 0.013))
    head_frame(seg, fr)
    ey = [boxr(p + 'e' + str(sx), (0.075, 0.022, 0.02), (sx * 0.045, 0.145, 0.222), 'eye', rot=(0, 0, sx * 0.22), bev=0) for sx in (1, -1)]
    eyes_node(seg, (0, 0.145, 0.222), ey)
    sk = W_(prism(p + 'sk', [(-0.26, 0.0), (0.3, 0.0), (0.36, 0.05), (0.04, 0.22), (-0.26, 0.24)], 0.4, 'zy', (0, 0.08, 0), 'armor', bev=0.012), 'paint')
    prow = W_(prism(p + 'pw', [(0.28, 0.0), (0.5, 0.04), (0.48, 0.07), (0.28, 0.1)], 0.1, 'zy', (0, 0.0, 0), 'armor', bev=0.006), 'bare')
    rf = W_(cylAB(p + 'rf', (-0.2, 0.2, 0.06), (-0.2, 0.2, 0.28), 0.03, 'armor', 8), 'bare')
    blades = []
    for sx in (1, -1):
        blades.append(W_(prism(p + 'bl', [(-0.2, 0.0), (-0.48, 0.1), (-0.52, 0.17), (-0.24, 0.1)], 0.025, 'zy', (sx * 0.13, 0.28, 0), 'paint', rot=(0, sx * 0.3, sx * 0.2), bev=0.004), 'paint'))
    saw = [(-0.24 + 0.06 * i, 0.0 if i % 2 else 0.07) for i in range(9)]
    blades.append(W_(prism(p + 'saw', saw + [(0.24, -0.03), (-0.24, -0.03)], 0.03, 'zy', (0, 0.335, -0.06), 'paint', bev=0.003), 'paint'))
    head_plate(seg, [sk, prow, rf] + blades, 'head.skull', 1, (0, 0.2, 0))
    jaw = [W_(prism(p + 'md', [(-0.12, 0.0), (0.3, 0.02), (0.3, 0.06), (-0.12, 0.1)], 0.07, 'zy', (sx * 0.15, 0.02, 0.02), 'armor2', rot=(0, -sx * 0.12, 0), bev=0.008), 'bare') for sx in (1, -1)]
    head_plate(seg, jaw, 'head.mandible', 0, (0, 0.06, 0.1))
    return seg


def head_scavenger():
    """Scavenger: camera-box head, asymmetric lens cluster (big lens, small lens, IR dot), roll-cage
    hoops over a yellow-banded housing, side lamp, tilted salvaged dish on a mast, periscope probe."""
    seg = K.segment('head_scavenger')
    p = 'hv_'
    fr = [W_(lathe(p + 'nk', [(0.0, 0.0), (0.07, 0.0), (0.05, 0.15), (0.0, 0.15)], 10, (0, 0, 0), 'y', 'frame', bev=0), 'frame'),
          W_(boxr(p + 'blk', (0.24, 0.18, 0.24), (0, 0.24, 0), 'frame', bev=0.02), 'frame'),
          W_(lathe(p + 'lb', [(0.0, 0.0), (0.1, 0.0), (0.105, 0.015), (0.1, 0.1), (0.075, 0.1), (0.075, 0.09), (0.0, 0.09)], 14, (0.06, 0.24, 0.1), 'z', 'frame'), 'frame'),
          W_(lathe(p + 'ls', [(0.0, 0.0), (0.045, 0.0), (0.045, 0.08), (0.034, 0.08), (0.034, 0.07), (0.0, 0.07)], 10, (-0.11, 0.29, 0.1), 'z', 'frame'), 'frame'),
          W_(lathe(p + 'lr', [(0.068, 0.09), (0.11, 0.09), (0.11, 0.105), (0.068, 0.105)], 14, (0.06, 0.24, 0.1), 'z', 'frame', bev=0), 'steel'),
          hose(p + 'hs', [(0.06, 0.0, -0.05), (0.1, 0.08, -0.08), (0.07, 0.16, -0.1)], 0.015)]
    head_frame(seg, fr)
    ey = [lathe(p + 'e1', [(0.0, 0.0), (0.075, 0.0), (0.075, 0.008), (0.04, 0.016), (0.0, 0.018)], 14, (0.06, 0.24, 0.19), 'z', 'eye', bev=0),
          lathe(p + 'e2', [(0.0, 0.0), (0.033, 0.0), (0.033, 0.01), (0.0, 0.012)], 10, (-0.11, 0.29, 0.172), 'z', 'eye', bev=0),
          lathe(p + 'e3', [(0.0, 0.0), (0.022, 0.0), (0.022, 0.02), (0.0, 0.02)], 8, (-0.11, 0.18, 0.13), 'z', 'eye', bev=0)]
    eyes_node(seg, (0, 0.24, 0.19), ey)
    hs = W_(boxr(p + 'hsg', (0.36, 0.22, 0.27), (0, 0.27, -0.05), 'armor', bev=0.022), 'rusty')
    band = W_(boxr(p + 'band', (0.375, 0.07, 0.22), (0, 0.35, -0.06), 'paint', bev=0.008), 'paint')
    cage = [W_(sweep(p + 'cg', [(math.cos(a) * 0.205, 0.33 + math.sin(a) * 0.205, z) for a in [PI * j / 8 for j in range(9)]], 0.018, 0.018, 'armor', up=(0, 0, 1), smooth=1), 'bare') for z in (0.05, -0.14)]
    cage.append(W_(sweep(p + 'cgt', [(0, 0.535, 0.05), (0, 0.54, -0.045), (0, 0.535, -0.14)], 0.018, 0.018, 'armor', up=(1, 0, 0), smooth=1), 'bare'))
    lamp = W_(lathe(p + 'lmp', [(0.0, 0.0), (0.05, 0.0), (0.055, 0.02), (0.055, 0.1), (0.04, 0.1), (0.04, 0.09), (0.0, 0.09)], 10, (0.3, 0.26, -0.01), 'z', 'armor'), 'bare')
    lampb = W_(boxr(p + 'lmb', (0.12, 0.03, 0.03), (0.22, 0.26, 0.0), 'armor', bev=0.004), 'bare')
    mast = W_(cylAB(p + 'mst', (0.08, 0.38, -0.16), (0.12, 0.64, -0.16), 0.012, 'armor', 6, bev=0), 'bare')
    dish = W_(rotated(lathe(p + 'dsh', [(0.0, 0.0), (0.17, 0.055), (0.172, 0.068), (0.0, 0.014)], 12, (0, 0, 0), 'y', 'armor', bev=0.003), (0.12, 0.66, -0.16), -0.7, 0.3), 'rusty')
    feed = W_(cylAB(p + 'fd', (0.12, 0.66, -0.16), (0.15, 0.78, -0.07), 0.01, 'armor', 6, bev=0), 'bare')
    head_plate(seg, [hs, lamp, lampb, mast, dish, feed, band] + cage, 'head.housing', 1, (0, 0.28, -0.04))
    pr = [W_(cylAB(p + 'p1', (-0.16, 0.38, -0.18), (-0.16, 0.52, -0.06), 0.012, 'armor2', 6, bev=0), 'bare'),
          W_(cylAB(p + 'p2', (-0.16, 0.52, -0.06), (-0.16, 0.45, 0.08), 0.012, 'armor2', 6, bev=0), 'bare'),
          W_(boxr(p + 'p3', (0.05, 0.03, 0.04), (-0.16, 0.45, 0.09), 'armor2', bev=0.004), 'bare')]
    head_plate(seg, pr, 'head.probe', 0, (-0.16, 0.47, -0.05))
    return seg


def head_brute():
    """Thug: wide low skull sunk forward, heavy underbite jaw with teeth and a welded bar cage, frowning
    V slits under a brow bar, spike crest, two bent exhaust horns, red war paint."""
    seg = K.segment('head_brute')
    p = 'hb_'
    fr = neck_parts(p, 0.08, 0.08)
    fr.append(W_(prism(p + 'blk', [(-0.16, 0.08), (0.16, 0.08), (0.17, 0.2), (-0.17, 0.22)], 0.26, 'xy', (0, 0, 0.04), 'frame', bev=0.012), 'frame'))
    fr.append(W_(boxr(p + 'slot', (0.27, 0.06, 0.05), (0, 0.172, 0.16), 'frame', bev=0.006), 'dark'))
    fr.append(W_(cylAB(p + 'hg', (-0.19, 0.11, -0.02), (0.19, 0.11, -0.02), 0.045, 'frame', 10), 'frame'))
    head_frame(seg, fr)
    ey = [boxr(p + 'e' + str(sx), (0.1, 0.024, 0.02), (sx * 0.058, 0.172, 0.188), 'eye', rot=(0, 0, -sx * 0.2), bev=0) for sx in (1, -1)]
    eyes_node(seg, (0, 0.172, 0.188), ey)
    sk = W_(prism(p + 'sk', [(-0.2, 0.0), (0.16, 0.0), (0.24, 0.04), (0.2, 0.1), (0.02, 0.16), (-0.2, 0.13)], 0.44, 'zy', (0, 0.2, 0), 'armor', bev=0.014), 'paint')
    brow = W_(prism(p + 'br', [(0.0, 0.0), (0.075, 0.01), (0.075, 0.045), (0.0, 0.062)], 0.46, 'zy', (0, 0.2, 0.175), 'armor', bev=0.008), 'bare')
    sp = []
    for i in range(5):
        L = 0.1 + i * 0.025
        a0 = (0, 0.36 + i * 0.008, 0.12 - i * 0.075)
        sp.append(W_(cylAB(p + 'sp', a0, (0, a0[1] + L * math.cos(0.45), a0[2] - L * math.sin(0.45)), 0.03 + i * 0.006, 'armor', 5, r2=0.002, bev=0), 'bare'))
    horns = []
    for sx in (1, -1):
        horns.append(W_(tube(p + 'hn', [(sx * 0.2, 0.26, -0.02), (sx * 0.32, 0.32, -0.04), (sx * 0.36, 0.46, -0.02), (sx * 0.32, 0.56, 0.04)], 0.03, 'armor', 3, 7), 'rusty'))
        horns.append(W_(lathe(p + 'hnt', [(0.026, 0.0), (0.036, 0.0), (0.042, 0.04), (0.032, 0.04)], 8, (sx * 0.32, 0.555, 0.04), 'y', 'armor', bev=0), 'rusty'))
    paint = [W_(boxr(p + 'pt', (0.06, 0.014, 0.34), (0.08, 0.36, -0.02), 'paint', rot=(0.1, 0.45, 0), bev=0), 'paint'),
             W_(boxr(p + 'pt', (0.06, 0.014, 0.3), (-0.1, 0.35, -0.04), 'paint', rot=(0.1, 0.45, 0), bev=0), 'paint')]
    head_plate(seg, [sk, brow] + sp + horns + paint, 'head.skull', 1, (0, 0.24, 0))
    jw = [W_(prism(p + 'jw', [(-0.21, -0.05), (0.21, -0.05), (0.19, 0.05), (-0.19, 0.05)], 0.22, 'xy', (0, 0.06, 0.12), 'armor2', rot=(-0.08, 0, 0), bev=0.012), 'bare')]
    for i in range(4):
        jw.append(W_(cylAB(p + 'th', (-0.09 + i * 0.06, 0.1, 0.205), (-0.09 + i * 0.06, 0.15, 0.21), 0.018, 'armor2', 4, r2=0.002, bev=0), 'bare'))
    for sx in (1, -1):
        jw.append(W_(boxr(p + 'ck', (0.06, 0.12, 0.2), (sx * 0.22, 0.1, 0.06), 'armor2', bev=0.01), 'rusty'))
    for x in (-0.1, 0.0, 0.1):
        jw.append(W_(cylAB(p + 'bar', (x, 0.1, 0.24), (x, 0.25, 0.25), 0.009, 'armor2', 6, bev=0), 'bare'))
    jw.append(W_(cylAB(p + 'barx', (-0.17, 0.24, 0.245), (0.17, 0.24, 0.245), 0.009, 'armor2', 6, bev=0), 'bare'))
    head_plate(seg, jw, 'head.jaw', 0, (0, 0.07, 0.12))
    return seg


def head_welder():
    """Mechanic: welding shield flipped UP over the brow on two hinge arms (dark glass window to the sky),
    round goggle lenses in deep cups on a strap, leather back flap."""
    seg = K.segment('head_welder')
    p = 'hw_'
    fr = neck_parts(p)
    fr.append(W_(boxr(p + 'blk', (0.26, 0.21, 0.24), (0, 0.22, 0), 'frame', bev=0.03), 'frame'))
    for sx in (1, -1):
        fr.append(W_(lathe(p + 'cup', [(0.0, 0.08), (0.062, 0.08), (0.066, 0.1), (0.066, 0.15), (0.05, 0.155), (0.05, 0.14), (0.0, 0.14)], 12, (sx * 0.07, 0.25, 0.0), 'z', 'frame'), 'frame'))
        fr.append(W_(lathe(p + 'hk', [(0.0, 0.0), (0.04, 0.0), (0.045, 0.012), (0.045, 0.03), (0.0, 0.03)], 10, (0.13 if sx > 0 else -0.16, 0.3, -0.01), 'x', 'frame'), 'steel'))
    fr.append(W_(lathe(p + 'strap', [(0.13, -0.012), (0.142, -0.012), (0.142, 0.012), (0.13, 0.012)], 14, (0, 0.25, 0.0), 'y', 'frame', bev=0), 'hose'))
    fr.append(W_(boxr(p + 'mth', (0.14, 0.06, 0.05), (0, 0.15, 0.12), 'frame', bev=0.008), 'dark'))
    head_frame(seg, fr)
    ey = [lensD(p + 'l' + str(sx), (sx * 0.07, 0.25, 0.145), 0.046, 0.014, 0.3) for sx in (1, -1)]
    eyes_node(seg, (0, 0.25, 0.147), ey)
    sh = W_(rotated(prism(p + 'sh', [(-0.19, -0.17), (0.19, -0.17), (0.2, 0.13), (0.14, 0.17), (-0.14, 0.17), (-0.2, 0.13)], 0.04, 'xz', (0, 0, 0), 'armor', bev=0.01), (0, 0.46, 0.06), -0.38), 'paint')
    win = W_(rotated(boxr(p + 'win', (0.22, 0.012, 0.09), (0, 0, 0), 'armor2', bev=0.003), (0, 0.484, 0.11), -0.38), 'dark')
    arms = [W_(boxr(p + 'arm', (0.025, 0.17, 0.045), (sx * 0.2, 0.37, 0.04), 'armor2', rot=(-0.55, 0, 0), bev=0.005), 'bare') for sx in (1, -1)]
    hb = W_(boxr(p + 'hb', (0.3, 0.03, 0.08), (0, 0.5, -0.02), 'armor2', rot=(-0.38, 0, 0), bev=0.006), 'bare')
    head_plate(seg, [sh, win, hb] + arms, 'head.shield', 1, (0, 0.42, 0.08))
    fl = [W_(sheet(p + 'fl', [(-0.16, 0.08), (0.16, 0.08), (0.17, 0.31), (-0.17, 0.32)], lambda u, v: (u, v, -0.135 - 0.09 * (0.31 - v) - 0.05 * u * u), 0.014, 'cloth', cuts=1, out=(0, 0, -1)), 'paint')]
    for sx in (1, -1):
        fl.append(W_(sheet(p + 'fs', [(-0.12, 0.1), (0.08, 0.1), (0.08, 0.3), (-0.12, 0.31)], plane_side(0.155, sx, az=0.1), 0.012, 'cloth', cuts=0, out=(sx, 0, 0)), 'paint'))
    head_plate(seg, fl, 'head.flap', 0, (0, 0.2, -0.13))
    return seg


def head_hood():
    """Slum resident: soft cloth hood (closed crown, open face, rolled brim) over a small sensor block,
    two mismatched round lenses, respirator filter, scarf wrapped round the neck; scrap half-mask."""
    from pdkit_upper import sellP
    seg = K.segment('head_hood')
    p = 'hh_'
    fr = neck_parts(p, 0.06, 0.1)
    fr.append(W_(boxr(p + 'blk', (0.22, 0.2, 0.22), (0, 0.22, 0), 'frame', bev=0.04), 'frame'))
    fr.append(W_(lathe(p + 't1', [(0.0, 0.05), (0.06, 0.05), (0.062, 0.12), (0.048, 0.125), (0.048, 0.115), (0.0, 0.115)], 12, (0.05, 0.255, 0.0), 'z', 'frame'), 'frame'))
    fr.append(W_(lathe(p + 't2', [(0.0, 0.05), (0.045, 0.05), (0.047, 0.12), (0.036, 0.125), (0.036, 0.115), (0.0, 0.115)], 10, (-0.055, 0.25, 0.0), 'z', 'frame'), 'frame'))
    fr.append(W_(rotated(lathe(p + 'flt', [(0.0, 0.0), (0.045, 0.0), (0.048, 0.012), (0.048, 0.06), (0.035, 0.07), (0.0, 0.07)], 10, (0, 0, 0), 'z', 'frame'), (-0.02, 0.14, 0.09), 0.25), 'frame'))
    fr.append(hose(p + 'hs', [(0.05, 0.12, 0.12), (0.12, 0.06, 0.05), (0.1, 0.0, -0.06)], 0.014))
    head_frame(seg, fr)
    ey = [lensD(p + 'l1', (0.05, 0.255, 0.117), 0.042, 0.014, 0.35), lensD(p + 'l2', (-0.055, 0.25, 0.117), 0.031, 0.014, 0.35)]
    eyes_node(seg, (0, 0.255, 0.119), ey)
    hP = sellP((0, 0.245, -0.03), (0.215, 0.26, 0.24), 0.9)
    edgeF = [(0.95, -2.5), (0.82, -1.5), (0.72, 0.0), (0.82, 1.5), (0.95, 2.5)]
    edgeB = [(2.35, -2.5), (2.75, -1.4), (2.95, 0.0), (2.75, 1.4), (2.35, 2.5)]
    hood = W_(patch(p + 'hd', hP, edgeF, edgeB, 0.0, 0.016, 'cloth', 6, 10, ks=0.2, kt=0.2, offf=lambda u, v: 0.012 * math.sin(v * 31) * u), 'paint')
    brim = W_(tube(p + 'brm', [hP(s_, t_, 0.004) for (s_, t_) in [(0.95, -2.5), (0.85, -1.8), (0.76, -0.9), (0.72, 0.0), (0.76, 0.9), (0.85, 1.8), (0.95, 2.5)]], 0.022, 'cloth2', 3, 6), 'paint')
    scarf = W_(lathe(p + 'scf', [(0.12 + 0.05 * math.cos(a), 0.035 * math.sin(a)) for a in [2 * PI * j / 6 for j in range(6)]], 12, (0, 0.08, 0.0), 'y', 'cloth2', bev=0), 'paint')
    tail = W_(sheet(p + 'tl', [(0.06, 0.08), (0.12, 0.08), (0.14, -0.14), (0.08, -0.16)], plane_front(0.15, ax=0.2), 0.012, 'cloth2', cuts=0, out=(0, 0, 1)), 'paint')
    head_plate(seg, [hood, brim, scarf, tail], 'head.hood', 1, (0, 0.3, -0.04))
    mk = [W_(prism(p + 'mk', [(-0.04, 0.0), (0.1, 0.01), (0.12, 0.08), (-0.04, 0.1)], 0.26, 'zy', (0, 0.08, 0.06), 'armor', bev=0.006), 'rusty')]
    mk += [W_(rivet(p + 'rv', (sx * 0.1, 0.14, 0.17), (0, 0, 1), 0.011, 'armor'), 'bare') for sx in (1, -1)]
    head_plate(seg, mk, 'head.mask', 0, (0, 0.13, 0.1))
    return seg


# ================================================================== arm (left, side +1)
U0, F0 = 0.46, 0.40


def build_arm():
    s = 1
    U, F = U0, F0
    # ---- upper frame (shoulder > elbow)
    seg = K.segment('armU')
    p = 'au_'
    fr = [W_(K.sphere(p + 'ball', 0.095, (0, 0, 0), 'frame', None, (1, 1, 1), 9, 6), 'frame'),
          W_(lathe(p + 'brg', [(0.07, -0.012), (0.104, -0.012), (0.104, 0.012), (0.07, 0.012)], 14, (0, -0.075, 0), 'y', 'frame', bev=0), 'steel')]
    bake_xform(fr[0])
    # humerus: C-channel (two flanges + web), tapered, lightening holes in the web
    for sx in (1, -1):
        fr.append(W_(prism(p + 'fl', [(-0.035, -0.08), (0.035, -0.08), (0.024, -(U - 0.07)), (-0.024, -(U - 0.07))], 0.012, 'zy', (sx * 0.042, 0, 0), 'frame', bev=0.003, seg=1), 'frame'))
    web = prism(p + 'web', [(-0.05, -0.08), (0.05, -0.08), (0.032, -(U - 0.06)), (-0.032, -(U - 0.06))], 0.072, 'xy', (0, 0, 0), 'frame', bev=0.004, seg=1)
    for y in (-0.17, -0.29):
        ct = K.cyl(p + 'hole', 0.022, 0.2, (0, y, 0), 'x', 'frame', None, 10)
        K.cut(web, ct)
    fr.append(W_(web, 'frame'))
    # elbow fork cheeks
    for sx in (1, -1):
        fr.append(W_(prism(p + 'fk', [(-0.045, 0.075), (0.045, 0.075), (0.056, -0.02), (0.0, -0.075), (-0.056, -0.02)], 0.022, 'zy', (sx * 0.072, -U + 0.04, 0), 'frame', bev=0.004, seg=1), 'frame'))
    # live piston lug (front inner) + rear damper ram + hose
    fr.append(W_(boxr(p + 'lug', (0.05, 0.05, 0.06), (-s * 0.035, -0.1, 0.05), 'frame', bev=0.006), 'frame'))
    rr = ram(p + 'dmp', (0, -0.08, -0.075), (0, -U + 0.08, -0.065), 0.02)
    rods = [o for o in rr if o.data.materials[0].name.startswith('rod')]
    fr += [o for o in rr if o not in rods]
    fr.append(hose(p + 'hs', [(s * 0.06, -0.04, -0.03), (s * 0.1, -U * 0.5, -0.06), (s * 0.06, -U + 0.05, -0.03)], 0.016))
    f = J(fr, 'frame_armU')
    parent_local(f, seg)
    rd = J(rods, 'rod_armU', 'chrome')
    parent_local(rd, seg)
    # plate: scrap bent outer sheet + rear sheet held by clamp bands (front-inner open: actuator visible)
    aw = 0.28
    yc, h = -U * 0.42, U * 0.64
    So = plane_side(s * aw * 0.47, s, az=-0.12, ay=0.05, cy=yc, fold=[((0.075, yc), (0.0, -1.0), 0.9)])
    o_out = [(-aw * 0.44, yc + h / 2), (aw * 0.4, yc + h * 0.46), (aw * 0.46, yc - h * 0.2), (aw * 0.3, yc - h / 2), (-aw * 0.4, yc - h * 0.44), (-aw * 0.47, yc + h * 0.1)]
    outer = W_(sheet(p + 'po', o_out, So, 0.012, 'armor', folds=[((0.075, yc), (0.0, -1.0))], cuts=1, out=(s, 0, 0)), 'paint')
    Sr = plane_front(-aw * 0.42, ax=0.06, ay=0.05, cx=0, cy=yc)
    rear = W_(sheet(p + 'pr', [(-aw * 0.36, yc + h * 0.4), (aw * 0.36, yc + h * 0.42), (aw * 0.3, yc - h * 0.4), (-aw * 0.34, yc - h * 0.36)], Sr, 0.01, 'armor', cuts=0, out=(0, 0, -1)), 'bare')
    bands = []
    for dy in (h * 0.3, -h * 0.28):
        ring = [(s * 0.02 + math.cos(a) * aw * 0.5, yc + dy, math.sin(a) * aw * 0.47) for a in [-1.9 + 3.6 * j / 10 for j in range(11)]]
        bands.append(W_(sweep(p + 'bnd', ring, 0.006, 0.022, 'armor', up=(0, 1, 0), smooth=1), 'bare'))
    ua = J([outer, rear] + bands, 'upperArm')
    K.set_origin(ua, (0, -U * 0.42, 0))
    K.plate(ua, 'upperArm', 'upperArm', 'arm', 0)
    parent_local(ua, seg)

    # ---- forearm frame (elbow > wrist)
    seg2 = K.segment('armF')
    p = 'af_'
    fr = [W_(gear(p + 'eg', 0.066, 10, 0.03, (s * 0.06, 0, 0), 'x', 'frame', tooth=0.014), 'steel'),
          W_(lathe(p + 'hub', [(0.0, 0.0), (0.055, 0.0), (0.055, 0.12), (0.0, 0.12)], 12, (-0.06, 0, 0), 'x', 'frame'), 'frame')]
    for sx in (1, -1):
        fr.append(W_(prism(p + 'bm', [(-0.026, -0.02), (0.026, -0.02), (0.017, -(F - 0.04)), (-0.017, -(F - 0.04))], 0.024, 'zy', (sx * 0.034, 0, 0), 'frame', bev=0.003, seg=1), 'frame'))
    fr.append(W_(boxr(p + 'mid', (0.09, 0.05, 0.05), (0, -F * 0.5, 0), 'frame', bev=0.006), 'dark'))
    fr.append(W_(lathe(p + 'wr', [(0.03, -0.025), (0.052, -0.025), (0.058, -0.015), (0.058, 0.015), (0.052, 0.025), (0.03, 0.025)], 8, (0, -F + 0.025, 0), 'y', 'frame', bev=0), 'frame'))
    rods = []
    for sx in (1, -1):
        rr = ram(p + 'wa', (sx * 0.05, -F * 0.4, 0.032), (sx * 0.045, -F + 0.045, 0.036), 0.011, rod='frame', lugs=False)
        fr += rr
    fr.append(W_(boxr(p + 'lug', (0.045, 0.05, 0.06), (-s * 0.035, -0.13, 0.05), 'frame', bev=0.006), 'frame'))
    fr.append(W_(cylAB(p + 'rr', (0, -0.04, -0.05), (0, -F + 0.06, -0.04), 0.012, 'frame', 6, bev=0), 'steel'))
    f = J(fr, 'frame_armF')
    parent_local(f, seg2)
    # forearm plates: full = 7-sided pipe-section sleeve + bolted side sheet + rust band; light = slim
    for kind in ('full', 'light'):
        full = kind == 'full'
        fw = 0.28 if full else 0.2
        fh = F * (0.74 if full else 0.58)
        yc = -F * 0.5
        sl = W_(lathe(p + 'sl' + kind, [(fw * 0.46 - 0.012, -fh / 2), (fw * 0.46, -fh / 2), (fw * 0.52, fh / 2), (fw * 0.52 - 0.012, fh / 2)], 7, (0, yc, 0.01), 'y', 'armor', bev=0.003), 'paint')
        parts = [sl]
        if full:
            ss = sheet(p + 'sd', [(-fw * 0.42, yc + fh * 0.45), (fw * 0.38, yc + fh * 0.42), (fw * 0.3, yc - fh * 0.45), (-fw * 0.4, yc - fh * 0.4)],
                       plane_side(s * (fw * 0.53 + 0.008), s, az=0.05), 0.01, 'armor', cuts=0, out=(s, 0, 0))
            parts.append(W_(ss, 'bare'))
            parts += [W_(rivet(p + 'rv', (s * (fw * 0.53 + 0.018), yc + dy, 0.01), (s, 0, 0), 0.012, 'armor'), 'bare') for dy in (fh * 0.35, -fh * 0.35)]
            parts.append(W_(lathe(p + 'band', [(fw * 0.5, -0.025), (fw * 0.53, -0.025), (fw * 0.53, 0.025), (fw * 0.5, 0.025)], 7, (0, yc - fh * 0.25, 0.01), 'y', 'armor', bev=0), 'rusty'))
        else:
            parts.append(W_(lathe(p + 'cuff', [(fw * 0.5, -0.015), (fw * 0.56, -0.015), (fw * 0.56, 0.015), (fw * 0.5, 0.015)], 7, (0, yc + fh * 0.3, 0.01), 'y', 'armor', bev=0), 'bare'))
        fa = J(parts, 'forearm_' + kind)
        K.set_origin(fa, (0, yc, 0))
        K.plate(fa, 'forearm', 'forearm', 'arm', 0)
        parent_local(fa, seg2)
    # elbow cap behind the hinge (rust, crooked)
    ec = W_(prism(p + 'ec', [(-0.075, 0.05), (0.0, 0.078), (0.075, 0.05), (0.068, -0.068), (-0.066, -0.066)], 0.06, 'xy', (0, 0, -0.085), 'rust', rot=(0, 0, 0.15), bev=0.008), 'rust')
    ecp = J([ec], 'elbowCap')
    K.set_origin(ecp, (0, 0, -0.08))
    K.plate(ecp, 'elbowCap', 'forearm', 'arm', 1)
    parent_local(ecp, seg2)

    # ---- torn stump (U = 0.2, no armour)
    seg3 = K.segment('armS')
    p = 'as_'
    Us = 0.2
    fr = [W_(K.sphere(p + 'ball', 0.1, (0, 0, 0), 'frame', None, (1, 1, 1), 9, 6), 'frame'),
          W_(boxr(p + 'st', (0.075, Us * 0.8, 0.075), (0, -Us * 0.4, 0.01), 'frame', rot=(0.06, 0, 0.04), bev=0.006), 'frame'),
          W_(lathe(p + 'rim', [(0.1, -0.035), (0.125, -0.035), (0.13, 0.03), (0.105, 0.03)], 7, (0, -0.1, 0), 'y', 'frame', bev=0.003), 'dark')]
    bake_xform(fr[0])
    for i in range(5):
        a = i / 5 * 2 * PI
        fr.append(W_(prism(p + 'sh', [(-0.025, 0.0), (0.025, 0.0), (0.01, -(0.08 + (i % 2) * 0.05)), (-0.005, -(0.06 + (i % 2) * 0.04))], 0.014, 'xy',
                           (math.sin(a) * 0.12, -0.13, math.cos(a) * 0.12), 'frame', rot=(0.3 * math.cos(a), a, 0.3 * math.sin(a)), bev=0.002, seg=1), 'rusty'))
    fr.append(hose(p + 'h1', [(s * 0.03, -0.1, 0.03), (s * 0.06, -Us * 0.8, 0.07), (s * 0.02, -Us - 0.04, 0.1)], 0.018))
    fr.append(hose(p + 'h2', [(-s * 0.04, -0.1, -0.02), (-s * 0.08, -Us * 0.7, -0.04), (-s * 0.06, -Us, 0.0)], 0.016))
    fr.append(W_(tube(p + 'w', [(0.0, -0.12, 0.0), (0.02, -0.2, 0.04), (0.05, -0.26, 0.02)], 0.006, 'frame', 4, 5), 'burn'))
    f = J(fr, 'frame_armS')
    parent_local(f, seg3)
    return seg, seg2, seg3


# ================================================================== legs (left, side +1)
T0, S0, AH = 0.4, 0.4, 0.09


def build_legs():
    side = 1
    # ---- pelvis (origin = pelvis node; hips at (+-0.2, -0.1, 0))
    seg = K.segment('pelvis')
    p = 'lp_'
    fr = [W_(prism(p + 'box', [(-0.16, -0.13), (0.16, -0.13), (0.17, 0.0), (0.12, 0.03), (-0.12, 0.03), (-0.17, 0.0)], 0.24, 'xy', (0, 0, 0), 'frame', bev=0.012), 'frame'),
          W_(cylAB(p + 'axle', (-0.25, -0.1, 0), (0.25, -0.1, 0), 0.05, 'frame', 12), 'steel'),
          W_(lathe(p + 'slew', [(0.07, 0.0), (0.12, 0.0), (0.125, 0.01), (0.125, 0.03), (0.12, 0.04), (0.07, 0.04)], 14, (0, 0.02, 0), 'y', 'frame', bev=0), 'dark'),
          hose(p + 'hs', [(0.12, 0.0, 0.1), (0.2, -0.08, 0.12), (0.22, -0.18, 0.08)], 0.016),
          hose(p + 'hs2', [(-0.1, 0.0, -0.11), (-0.18, -0.06, -0.12), (-0.21, -0.16, -0.07)], 0.013)]
    for sx in (1, -1):
        fr.append(W_(lathe(p + 'hb', [(0.0, 0.0), (0.075, 0.0), (0.08, 0.01), (0.08, 0.04), (0.075, 0.05), (0.0, 0.05)], 12, (0.1 if sx > 0 else -0.15, -0.1, 0), 'x', 'frame'), 'frame'))
    f = J(fr, 'frame_pelvis')
    parent_local(f, seg)
    pf = W_(sheet(p + 'pf', [(-0.18, -0.165), (0.21, -0.17), (0.22, -0.02), (0.08, 0.005), (-0.19, 0.0)], plane_front(0.165, ax=0.0, ay=0.2, cx=0.02, cy=-0.08, fold=[((-0.08, 0.0), (0.0, 1.0), 0.7), ((0.1, 0.0), (0.0, -1.0), 0.6)]), 0.012, 'armor2',
                    folds=[((-0.08, 0.0), (0.0, 1.0)), ((0.1, 0.0), (0.0, -1.0))], cuts=0, out=(0, 0, 1)), 'bare')
    rv = [W_(rivet(p + 'rv', (x, y, 0.17), (0, 0, 1), 0.012, 'armor2'), 'bare') for (x, y) in ((-0.15, -0.03), (0.17, -0.04))]
    pfo = J([pf] + rv, 'pelvis.F')
    K.set_origin(pfo, (0, -0.08, 0.15))
    K.plate(pfo, 'pelvis.F', 'pelvis', 'legs', 0)
    parent_local(pfo, seg)
    pb = W_(sheet(p + 'pb', [(-0.25, -0.14), (0.24, -0.13), (0.25, 0.03), (-0.24, 0.035)], lambda u, v: (u, v, -0.16 - 0.25 * u * u + 0.05 * (v + 0.05) - 0.012 * u), 0.012, 'rust', cuts=1, out=(0, 0, -1)), 'rust')
    pbo = J([pb], 'pelvis.B')
    K.set_origin(pbo, (0, -0.05, -0.15))
    K.plate(pbo, 'pelvis.B', 'pelvis', 'legs', 1)
    parent_local(pbo, seg)

    # ---- thigh (origin = hip joint)
    T = T0
    seg2 = K.segment('thigh')
    p = 'lt_'
    fr = [W_(lathe(p + 'hd', [(0.0, 0.0), (0.08, 0.0), (0.088, 0.015), (0.088, 0.135), (0.08, 0.15), (0.0, 0.15)], 12, (-0.075, 0, 0), 'x', 'frame'), 'frame'),
          W_(gear(p + 'hg', 0.075, 10, 0.02, (side * 0.085, 0, 0), 'x', 'frame', tooth=0.014), 'steel'),
          W_(cylAB(p + 'fem', (0, -0.05, 0), (0, -T + 0.04, 0), 0.045, 'frame', 6, r2=0.04), 'frame'),
          W_(boxr(p + 'plug', (0.05, 0.06, 0.06), (side * 0.075 * 0.85, -0.07, 0.08), 'frame', bev=0.006), 'frame'),
          hose(p + 'hs', [(-side * 0.05, -0.02, 0.05), (-side * 0.08, -T * 0.5, 0.07), (-side * 0.05, -T + 0.03, 0.06)], 0.014)]
    fr += ram(p + 'rp', (0, -0.06, -0.075), (0, -T + 0.06, -0.07), 0.024, rod='frame')
    f = J(fr, 'frame_thigh')
    parent_local(f, seg2)
    yc = -T * 0.47
    S1 = plane_side(-side * 0.1, -side, az=0.0, fold=[((-0.06, 0.0), (0.0, 1.0), 1.0)])
    o1 = W_(sheet(p + 'to', [(-0.11, yc + T * 0.36), (0.06, yc + T * 0.38), (0.09, yc - T * 0.3), (0.0, yc - T * 0.36), (-0.1, yc - T * 0.33)], S1, 0.012, 'armor',
                  folds=[((-0.06, 0.0), (0.0, 1.0))], cuts=0, out=(-side, 0, 0)), 'paint')
    S2 = plane_front(-0.1, ax=0.1, cx=0.0)
    o2 = W_(sheet(p + 'tr', [(-0.09, yc + T * 0.33), (0.09, yc + T * 0.35), (0.08, yc - T * 0.3), (-0.08, yc - T * 0.32)], S2, 0.01, 'armor', cuts=0, out=(0, 0, -1)), 'bare')
    bands = []
    for dy in (T * 0.22, -T * 0.2):
        ring = [(-side * 0.02 + math.cos(a) * 0.105, yc + dy, -0.01 + math.sin(a) * 0.105) for a in [0.6 + (2 * PI - 1.5) * j / 10 for j in range(11)]]
        bands.append(W_(sweep(p + 'bnd', ring, 0.006, 0.02, 'armor', up=(0, 1, 0), smooth=1), 'bare'))
    th = J([o1, o2] + bands, 'thighL')
    K.set_origin(th, (0, yc, 0.01))
    K.plate(th, 'thighL', 'thigh', 'legL', 0)
    parent_local(th, seg2)
    for mat_, kind in (('rust', 'rust'), ('armor2', 'bare')):
        Sf = plane_front(0.125, ax=-side * 0.15, ay=0.05, cx=0.0, cy=-T * 0.45)
        tf = W_(sheet(p + 'tf', [(-side * 0.1, -T * 0.45 + T * 0.25), (side * 0.03, -T * 0.45 + T * 0.26), (side * 0.03, -T * 0.45 - T * 0.24), (-side * 0.09, -T * 0.45 - T * 0.25)], Sf, 0.011, mat_, cuts=0, out=(0, 0, 1)), kind)
        rv = [W_(rivet(p + 'rv', Sf(x, y), (0, 0, 1), 0.011, mat_), 'bare') for (x, y) in ((0.0, -T * 0.45 + 0.08), (-side * 0.07, -T * 0.45 - 0.07))]
        tfo = J([tf] + rv, 'thighL.F_' + mat_)
        K.set_origin(tfo, (0, -T * 0.45, 0.15))
        K.plate(tfo, 'thighL.F', 'thigh', 'legL', 1)
        parent_local(tfo, seg2)

    # ---- shin (origin = knee)
    S = S0
    seg3 = K.segment('shin')
    p = 'ls_'
    fr = [W_(lathe(p + 'kd', [(0.0, 0.0), (0.07, 0.0), (0.076, 0.015), (0.076, 0.145), (0.07, 0.16), (0.0, 0.16)], 12, (-0.08, 0, 0), 'x', 'frame'), 'frame'),
          W_(gear(p + 'kg', 0.085, 10, 0.025, (side * 0.095, 0, 0), 'x', 'frame', tooth=0.016), 'steel'),
          W_(lathe(p + 'kc', [(0.0, 0.0), (0.035, 0.0), (0.035, 0.03), (0.0, 0.03)], 8, (side * 0.1, 0, 0), 'x', 'frame', bev=0), 'dark'),
          W_(boxr(p + 'bone', (0.07, S, 0.07), (0, -S / 2, 0), 'frame', bev=0.008), 'frame'),
          W_(boxr(p + 'plug', (0.045, 0.05, 0.05), (side * 0.075 * 0.85, -0.06, 0.095), 'frame', bev=0.005), 'frame'),
          W_(boxr(p + 'aplug', (0.04, 0.05, 0.05), (side * 0.085, -S * 0.3, 0.06), 'frame', bev=0.005), 'frame')]
    fr += ram(p + 'rp', (0, -0.04, -0.07), (0, -S + 0.06, -0.065), 0.022, rod='frame')
    fr += ram(p + 'ap', (side * 0.085, -S * 0.32, 0.075), (side * 0.085, -S + 0.05, 0.085), 0.017, rod='frame', lugs=False)
    for sx in (1, -1):
        fr.append(W_(prism(p + 'ay', [(-0.04, 0.05), (0.04, 0.05), (0.045, -0.01), (0.0, -0.05), (-0.045, -0.01)], 0.02, 'zy', (sx * 0.06, -S + 0.04, 0), 'frame', bev=0.003, seg=1), 'frame'))
    f = J(fr, 'frame_shin')
    parent_local(f, seg3)
    kn = W_(sheet(p + 'kn', [(-0.07, -0.055), (0.07, -0.06), (0.075, 0.05), (0.0, 0.075), (-0.07, 0.055)], plane_front(0.115, ax=side * 0.15, ay=-0.3, cy=0.01, fold=[((0.0, 0.03), (1.0, 0.0), 0.5)]), 0.014, 'rust',
                   folds=[((0.0, 0.03), (1.0, 0.0))], cuts=0, out=(0, 0, 1)), 'rust')
    kno = J([kn], 'kneeL')
    K.set_origin(kno, (0, 0.01, 0.1))
    K.plate(kno, 'kneeL', 'shin', 'legL', 1)
    parent_local(kno, seg3)
    yc = -S * 0.52
    sl = W_(lathe(p + 'sl', [(0.11 - 0.012, -S * 0.35), (0.11, -S * 0.35), (0.13, S * 0.35), (0.13 - 0.012, S * 0.35)][::-1], 6, (0, yc, -0.01), 'y', 'armor', bev=0.003, arc=(0.5, 2 * PI - 0.35)), 'paint')
    ring = W_(lathe(p + 'sr', [(0.13, -0.015), (0.14, -0.015), (0.14, 0.015), (0.13, 0.015)], 6, (0, yc - S * 0.2, -0.01), 'y', 'armor', bev=0), 'bare')
    sho = J([sl, ring], 'shinL')
    K.set_origin(sho, (0, yc, 0))
    K.plate(sho, 'shinL', 'shin', 'legL', 0)
    parent_local(sho, seg3)
    Sf = plane_front(0.13, ax=side * 0.12, ay=0.04, cy=-S * 0.45)
    sf = W_(sheet(p + 'sf', [(-side * 0.075, -S * 0.45 + S * 0.26), (side * 0.04, -S * 0.45 + S * 0.25), (side * 0.03, -S * 0.45 - S * 0.25), (-side * 0.07, -S * 0.45 - S * 0.24)], Sf, 0.01, 'armor2', cuts=0, out=(0, 0, 1)), 'bare')
    rv = [W_(rivet(p + 'rv', Sf(-side * 0.02, -S * 0.45 + dy), (0, 0, 1), 0.012, 'armor2'), 'bare') for dy in (0.08, -0.08)]
    sfo = J([sf] + rv, 'shinL.F')
    K.set_origin(sfo, (0, -S * 0.45, 0.13))
    K.plate(sfo, 'shinL.F', 'shin', 'legL', 2)
    parent_local(sfo, seg3)

    # ---- foot (origin = ankle)
    seg4 = K.segment('foot')
    p = 'lf_'
    fr = [W_(cylAB(p + 'ax', (-0.07, 0, 0), (0.07, 0, 0), 0.05, 'frame', 10), 'frame')]
    for sx in (1, -1):
        fr.append(W_(prism(p + 'yk', [(-0.05, 0.03), (0.06, 0.03), (0.04, -AH + 0.05), (-0.07, -AH + 0.05)], 0.025, 'zy', (sx * 0.08, 0, 0), 'frame', bev=0.003, seg=1), 'frame'))
    fr.append(W_(prism(p + 'sole', [(-0.13, 0.0), (0.2, 0.0), (0.18, 0.045), (-0.1, 0.06), (-0.13, 0.04)], 0.17, 'zy', (0, -AH, 0), 'frame', bev=0.01), 'frame'))
    fr.append(W_(cylAB(p + 'pin', (-0.095, -AH + 0.025, 0.2), (0.095, -AH + 0.025, 0.2), 0.022, 'frame', 8), 'steel'))
    for x in (-0.05, 0.05):
        fr.append(W_(prism(p + 'toe', [(0.0, 0.0), (0.12, 0.0), (0.13, 0.02), (0.0, 0.045)], 0.07, 'zy', (x, -AH, 0.2), 'frame', bev=0.006), 'dark'))
    fr.append(W_(prism(p + 'heel', [(0.0, 0.0), (-0.08, 0.0), (-0.06, 0.04), (0.0, 0.06)], 0.07, 'zy', (0, -AH, -0.12), 'frame', bev=0.006), 'frame'))
    f = J(fr, 'frame_foot')
    parent_local(f, seg4)
    Sft = lambda u, v: (u, -0.002 + 0.16 * max(0.0, 0.18 - v) * 0.0 + (0.05 - 0.2 * max(0.0, v - 0.06)) - 0.04, v)
    cov = W_(sheet(p + 'cv', [(-0.115, -0.02), (0.105, -0.02), (0.115, 0.24), (0.0, 0.265), (-0.11, 0.23)], Sft, 0.011, 'armor',
                   folds=[((0.0, 0.06), (1.0, 0.0))], cuts=0, out=(0, 1, 0.3)), 'paint')
    heel = W_(boxr(p + 'hl', (0.2, 0.08, 0.11), (0, -0.045, -0.1), 'armor', rot=(0.1, 0, 0), bev=0.01), 'rusty')
    rv = [W_(rivet(p + 'rv', (x, Sft(x, 0.2)[1] + 0.005, 0.2), (0, 1, 0.3), 0.012, 'armor'), 'bare') for x in (-0.08, 0.08)]
    fto = J([cov, heel] + rv, 'footL')
    K.set_origin(fto, (0, -0.04, 0.05))
    K.plate(fto, 'footL', 'foot', 'legL', 0)
    parent_local(fto, seg4)
    return seg, seg2, seg3, seg4


# ================================================================== build + layout
torsos = {k: build_torso(k) for k in ('light', 'std', 'heavy')}
heads = {'worker': head_worker(), 'raider': head_raider(), 'scavenger': head_scavenger(), 'brute': head_brute(), 'welder': head_welder(), 'hood': head_hood()}
armU, armF, armS = build_arm()
pel, thi, shi, foo = build_legs()

# spread segments for the AO bake (glb.ts ignores segment transforms)
X = {'light': -2.2, 'std': 0.0, 'heavy': 2.4}
for k_, s_ in torsos.items():
    s_.location = G(X[k_], 0, 0)
for i, (hk, h_) in enumerate(heads.items()):
    h_.location = G(-1.5 + i * 0.6, 2.2, 0)
for i, s_ in enumerate((armU, armF, armS)):
    s_.location = G(4.2 + i * 0.6, 1.0, 0)
for i, s_ in enumerate((pel, thi, shi, foo)):
    s_.location = G(-4.4 + i * 0.6, 1.0, 0)

preview = '--no-preview' not in sys.argv
if '--stats' in sys.argv or True:
    for s_ in list(torsos.values()) + list(heads.values()) + [armU, armF, armS, pel, thi, shi, foo]:
        print('SEG', s_.name, *seg_stats(s_))
finish_kit('lower_scrap')

if preview:
    # assemble a preview figure (std torso, worker head, left arm + mirrored right arm copy, legs)
    def place(seg, at):
        seg.location = G(*at)
    place(torsos['std'], (0, 0, 0))
    place(heads['worker'], (0, HEAD[1], 0))
    heads['worker'].scale = (1.1, 1.1, 1.1)
    place(armU, SH)
    place(armF, (SH[0], SH[1] - U0, 0))
    place(pel, (0, -0.02, 0))
    place(thi, (0.2, -0.12, 0))
    place(shi, (0.2, -0.12 - T0, 0))
    place(foo, (0.2, -0.12 - T0 - S0, 0))
    # mirrored copies for the right side (preview only)
    mir = []
    for seg_, at in ((armU, (-SH[0], SH[1], 0)), (armF, (-SH[0], SH[1] - U0, 0)), (thi, (-0.2, -0.12, 0)), (shi, (-0.2, -0.12 - T0, 0)), (foo, (-0.2, -0.12 - T0 - S0, 0))):
        e = bpy.data.objects.new('mir_' + seg_.name, None)
        bpy.context.scene.collection.objects.link(e)
        e.location = G(*at)
        e.scale = (-1, 1, 1)
        for c in seg_.children:
            if c.type == 'MESH' and not (c.name.startswith('forearm_light') or c.name.startswith('thighL.F_armor2')):
                d = c.copy()
                bpy.context.scene.collection.objects.link(d)
                d.parent = e
                mir.append(d)
    for o in list(armF.children) + list(thi.children):
        if o.name.startswith('forearm_light') or o.name.startswith('thighL.F_armor2'):
            o.hide_render = True
    for k_ in ('light', 'heavy'):
        for o in torsos[k_].children_recursive:
            o.hide_render = True
    for o in armS.children_recursive:
        o.hide_render = True
    bpy.context.view_layer.update()
    def md(root):
        return [o for o in root.children_recursive if o.type == 'MESH' and not o.hide_render]
    fig = md(torsos['std']) + md(heads['worker']) + md(armU) + md(armF) + md(pel) + md(thi) + md(shi) + md(foo) + mir
    V = {'front': (0, 0.08, 1), 'q34': (0.75, 0.3, 0.65), 'side': (1, 0.05, 0), 'back': (-0.3, 0.15, -1), 'game45': (0.45, 1.25, 0.9)}
    closeup('ls', fig, V, 'fig', 900)
    bare = [o for o in fig if not o.get('pd_tag') and not (o.parent and o.parent.get('pd_tag'))]
    closeup('ls', bare, {'front': V['front'], 'q34': V['q34']}, 'bare', 900)
    torso_only = md(torsos['std'])
    closeup('ls', torso_only, {'front': (0, 0.05, 1), 'q34': (0.7, 0.25, 0.7)}, 'torso', 900)
    for hk in heads:
        hv = {'front': (0, 0.1, 1), 'q34': (0.8, 0.25, 0.6), 'side': (1, 0.05, 0)} if hk == 'worker' else {'q34': (0.8, 0.3, 0.6)}
        closeup('ls', md(heads[hk]), hv, 'head_' + hk, 500)
