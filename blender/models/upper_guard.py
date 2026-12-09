"""
POWER DIVIDE Phase 10A - upper-city guard exterior (stage 1: torso + heads). Owner: agent U.

Build:  node blender/build.mjs upper_guard
Segments (game space, see MODEL_PIPELINE.md):
  torso_light / torso_std / torso_heavy   origin = waist (rig 'spine'); sockets: shoulders (+-0.62, 0.74, 0),
                                          head (0, 0.98, 0), core (0, 0.42, 0.30), back (0, 0.45, -0.30)
  head_sentinel / head_warden / head_heavy origin = neck joint, face +Z, child node 'eyes'
Plate ids (= procedural upper torso, body.ts upperArmor): collar (chestOuter), chest.L / chest.R (chest),
guard.L / guard.R (chest, core guards), back (back), shoulder.L / shoulder.R (shoulder), abdomen (pelvis),
skirt (pelvis, std / heavy). Heads: warden head.helmet + head.cheeks, sentinel head.shell, heavy
head.collar + head.hood (zone headOuter).

Design: a smooth superellipse body surface; every armour plate is a thick shell cut from that surface at
a layer offset (under-layer silver 'armor2', outer white 'armor'), so plates overlap and interlock. The
inner frame (graphite 'frame' / 'inner', 'trim' metal) is a real sub-structure: rib hull, deep core
housing with clamps, shoulder actuators on a clavicle yoke, waist drum, segmented abdomen, rams.
The core sits deep in its housing; its light ('core' material) only shows through seams and gaps.
"""
import bpy, math, os, sys
from mathutils import Matrix
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import pdkit as K
from pdkit import G
from pdkit_upper import *

K.reset()

PI = math.pi
SH = (0.62, 0.74, 0.0)
HEAD = (0.0, 0.98, 0.0)
CORE = (0.0, 0.42, 0.30)
BACK = (0.0, 0.45, -0.30)

# torso section table: y, half width a, half depth b, z centre c (std, before kind scaling)
PROFILE = [
    (-0.10, 0.17, 0.15, 0.00),
    (0.06, 0.165, 0.15, 0.015),
    (0.20, 0.18, 0.175, 0.05),
    (0.30, 0.205, 0.2, 0.08),
    (0.40, 0.235, 0.225, 0.085),
    (0.50, 0.28, 0.24, 0.07),
    (0.60, 0.345, 0.248, 0.05),
    (0.70, 0.40, 0.25, 0.035),
    (0.82, 0.43, 0.24, 0.015),
    (0.92, 0.42, 0.21, -0.01),
    (0.98, 0.34, 0.17, -0.03),
    (1.03, 0.22, 0.13, -0.03),
]

KINDS = {
    'light': dict(W=0.9, D=0.92, k=0.9, ps=0.88, skirt=False, lames=2),
    'std': dict(W=1.0, D=1.0, k=1.0, ps=1.0, skirt=True, lames=2),
    'heavy': dict(W=1.14, D=1.1, k=1.15, ps=1.16, skirt=True, lames=3),
}


class Body:
    def __init__(self, W, D, n=3.4):
        self.W, self.D, self.n = W, D, n

    def sec(self, y):
        a, b, c = catmull(PROFILE, y)
        return a * self.W, b * self.D, c * self.D

    def P(self, th, y, off=0.0):
        a, b, c = self.sec(y)
        s, co = math.sin(th), math.cos(th)
        ex = 2.0 / self.n
        x = math.copysign(abs(s) ** ex, s)
        z = math.copysign(abs(co) ** ex, co)
        # pectoral volume: the upper chest bulges forward either side of the sternum
        f = max(0.0, co) ** 1.5
        bump = 0.0
        # chevron: the front is two angled planes meeting at a forward sternum ridge (not a barrel)
        chev = (0.05 + 0.06 * sstep(0.45, 0.7, y)) * abs(x) * f
        return ((a + off) * x, y, c + (b + off + bump) * z - chev)


def bp(B, name, L, R, off, thick, material, nu=10, nv=8, **kw):
    return patch(name, B.P, L, R, off, thick, material, nu, nv, ks=0.32, kt=1.0, **kw)


def sym(fn):
    """fn(sx, tag) for both sides: sx = +1 left (game +X), -1 right."""
    return [fn(1, 'L'), fn(-1, 'R')]


def mx(pts, sx):
    return [(s * sx, t) for (s, t) in pts]


# ================================================================== inner frame
def torso_frame(seg, B, kd, pre):
    k = kd['k']
    parts = []
    # under-layer hull (graphite): upper rib hull all round, lower flanks; the front below the chest is
    # the open core bay (housing below)
    parts.append(bp(B, pre + 'hullU', [(-PI + 0.01, 0.56), (-PI + 0.01, 1.02)], [(PI - 0.01, 0.56), (PI - 0.01, 1.02)], -0.03, 0.02, 'frame', 20, 5, bev=0))
    # shoulder deck closing the top of the hull around the neck column
    def deckP(s, t, off):
        a, b, c = B.sec(1.02)
        return (t * (a - 0.03) * math.sin(s), 1.015 + off, c + t * (b - 0.03) * math.cos(s))
    parts.append(patch(pre + 'deck', deckP, [(-PI, 0.4), (-PI, 1.0)], [(PI, 0.4), (PI, 1.0)], 0.0, 0.02, 'frame', 14, 1, ks=0.2, bev=0))
    for sx in (1, -1):
        parts.append(bp(B, pre + 'hullS', mx([(0.62, 0.2), (0.62, 0.58)], sx), mx([(PI, 0.2), (PI, 0.58)], sx), -0.035, 0.02, 'frame', 5, 3, bev=0))
    # sternum keel + rib ridges on the hull (real raised structure, visible in plate gaps)
    for y in (0.64, 0.75, 0.86):
        for sx in (1, -1):
            parts.append(bp(B, pre + 'rib', mx([(0.18, y - 0.012), (0.18, y + 0.012)], sx), mx([(1.3, y - 0.03), (1.3, y - 0.006)], sx), -0.008, 0.024, 'inner', 6, 1, bev=0))
    parts.append(bp(B, pre + 'keel', [(-0.12, 0.52), (-0.08, 0.93)], [(0.12, 0.52), (0.08, 0.93)], 0.0, 0.035, 'frame', 4, 6, bev=0.006))
    # (spine column: inside the closed hull, never visible -> not modelled)
    # waist drum (pelvis joint) + bearing rings
    parts.append(lathe(pre + 'waist', [(0.0, -0.04), (0.12 * k, -0.04), (0.135 * k, -0.02), (0.135 * k, 0.07), (0.12 * k, 0.09), (0.0, 0.09)], 14, (0, 0, 0), 'y', 'frame'))
    parts.append(lathe(pre + 'wring', [(0.13 * k, 0.0), (0.15 * k, 0.005), (0.15 * k, 0.025), (0.13 * k, 0.03)], 14, (0, 0.025, 0), 'y', 'trim', bev=0))
    # segmented abdomen column (flex section): stacked discs narrowing to the waist
    for i, (y, r) in enumerate([(0.13, 0.135), (0.21, 0.152), (0.29, 0.17)]):
        parts.append(lathe(pre + 'abd', [(0.03, -0.022), (r * k, -0.022), (r * k + 0.012, 0.0), (r * k, 0.022), (0.03, 0.022)], 12, (0, y, -0.01), 'y', 'inner' if i % 2 else 'frame', bev=0))
    # abdominal rams (waist -> housing flanks)
    for sx in (1, -1):
        parts += ram(pre + 'aram', (sx * 0.1 * k, 0.05, 0.06), (sx * 0.17, 0.33, 0.17), 0.024 * k, 'frame', 'rod')
    # neck column + bearing
    parts.append(lathe(pre + 'neck', [(0.0, 0.0), (0.075 * k, 0.0), (0.07 * k, 0.1), (0.06 * k, 0.12), (0.0, 0.12)], 10, (0, 0.88, -0.01), 'y', 'frame', bev=0))
    parts.append(lathe(pre + 'nring', [(0.07, 0.0), (0.1, 0.006), (0.1, 0.026), (0.07, 0.032)], 12, (0, 0.9, -0.01), 'y', 'trim', bev=0))
    for sx in (1, -1):
        parts.append(tube(pre + 'ncab', [(sx * 0.05, 0.86, -0.08), (sx * 0.075, 0.93, -0.06), (sx * 0.055, 0.99, -0.03)], 0.011, 'inner', 4, 6))
    # clavicle yoke: neck base -> shoulder actuator (tapered beam), actuator drum + bearing ring
    for sx in (1, -1):
        parts.append(prism(pre + 'clav', mx([(0.06, 0.86), (0.36, 0.79), (0.44, 0.8), (0.44, 0.86), (0.36, 0.88), (0.08, 0.93)], sx), 0.11 * k, 'xy', (0, 0, -0.01), 'frame', bev=0.008))
        x0 = 0.43 if sx > 0 else -0.58
        parts.append(lathe(pre + 'act', [(0.0, 0.0), (0.105 * k, 0.0), (0.115 * k, 0.02), (0.115 * k, 0.13), (0.105 * k, 0.15), (0.0, 0.15)] if sx > 0 else
                           [(0.0, 0.0), (0.105 * k, 0.0), (0.115 * k, 0.02), (0.115 * k, 0.13), (0.105 * k, 0.15), (0.0, 0.15)][::-1], 14, (x0, 0.74, 0.0), 'x', 'frame'))
        parts.append(lathe(pre + 'actr', [(0.06, 0.0), (0.095, 0.0), (0.1, 0.012), (0.1, 0.03), (0.06, 0.03)], 14, (0.585 if sx > 0 else -0.615, 0.74, 0.0), 'x', 'trim', bev=0))
        # deltoid ram: rib hull -> actuator (working joint)
        parts += ram(pre + 'dram', (sx * 0.26 * B.W, 0.56, 0.1), (sx * 0.47, 0.7, 0.09), 0.02, 'frame', 'rod')
    # back mount bracket (back socket) + strut to the spine
    parts.append(boxr(pre + 'bmount', (0.2, 0.18, 0.05), (BACK[0], BACK[1], -0.27), 'frame', bev=0.01))
    parts.append(lathe(pre + 'bring', [(0.04, 0.0), (0.06, 0.0), (0.06, 0.02), (0.04, 0.02)], 12, (0, BACK[1], -0.315), 'z', 'trim', bev=0))
    return parts


def core_housing(seg, B, pre):
    """Deep cup housing at the core socket, clamp ring, energy conduits (core material) up to the
    shoulders, built-in core cell (the pdCore mesh) at the back of the cup."""
    cx, cy, cz = CORE
    parts = []
    # cup: outer wall + rim lip (open front), back plate
    parts.append(lathe(pre + 'cup', [(0.172, 0.13), (0.184, 0.15), (0.184, 0.28), (0.192, 0.296), (0.184, 0.306), (0.17, 0.304), (0.166, 0.16)], 16, (cx, cy, 0.0), 'z', 'inner'))
    parts.append(lathe(pre + 'cupb', [(0.0, 0.13), (0.175, 0.13), (0.175, 0.16), (0.0, 0.16)], 12, (cx, cy, 0.0), 'z', 'inner', bev=0))
    # clamp claws (four) holding the cell
    for i in range(4):
        a = PI / 4 + i * PI / 2
        x, y = cx + math.cos(a) * 0.145, cy + math.sin(a) * 0.145
        parts.append(boxr(pre + 'claw', (0.05, 0.03, 0.1), (x, y, 0.21), 'trim', rot=(0, 0, a), bev=0))
    # glow lip inside the rim (core light reads through the plastron seam)
    glow = [lathe(pre + 'lip', [(0.158, 0.288), (0.17, 0.288), (0.17, 0.298), (0.158, 0.298)], 18, (cx, cy, 0.0), 'z', 'core', bev=0)]
    # conduits from the housing up / out under the chest plates (glow through plate gaps)
    for sx in (1, -1):
        glow.append(tube(pre + 'cond', [(sx * 0.16, cy + 0.1, 0.24), (sx * 0.22, 0.6, 0.27), (sx * 0.3, 0.68, 0.25), (sx * 0.4, 0.72, 0.13)], 0.014, 'core', 4, 6))
        parts.append(tube(pre + 'condj', [(sx * 0.17, cy - 0.12, 0.22), (sx * 0.2, 0.24, 0.18), (sx * 0.1, 0.12, 0.1)], 0.016, 'inner', 4, 6))
    # built-in core cell (rig drives its emissive): deep at the back of the cup
    cell = lathe(pre + 'cell', [(0.0, -0.025), (0.07, -0.025), (0.08, -0.01), (0.08, 0.015), (0.06, 0.03), (0.0, 0.035)], 14, (cx, cy, 0.2), 'z', 'core', bev=0)
    return parts, glow, cell


# ================================================================== armour
def torso_armour(B, kd, pre):
    W = B.W
    plates = []

    # ---- core guards: thick two-layer plastron halves meeting at a narrow seam; the silver
    # under-layer opens a slim slit at the core (light reads through), the white shell stays shut
    for sx, side in ((1, 'L'), (-1, 'R')):
        under = bp(B, pre + 'gU' + side,
                   mx([(0.02, 0.21), (0.02, 0.37), (0.045, 0.39), (0.045, 0.45), (0.02, 0.47), (0.02, 0.62)], sx),
                   mx([(0.6, 0.27), (0.95, 0.37), (1.0, 0.5), (0.9, 0.6)], sx),
                   (0.035, 0.03), 0.03, 'armor2', 6, 7)
        top = bp(B, pre + 'gT' + side,
                 mx([(0.05, 0.235), (0.05, 0.36), (0.07, 0.38), (0.07, 0.46), (0.05, 0.48), (0.05, 0.6)], sx),
                 mx([(0.5, 0.29), (0.82, 0.38), (0.85, 0.48), (0.74, 0.58)], sx),
                 (0.072, 0.062), 0.034, 'armor', 6, 7)
        keel = bp(B, pre + 'gK' + side, mx([(0.1, 0.25), (0.1, 0.585)], sx), mx([(0.17, 0.27), (0.17, 0.575)], sx), (0.09, 0.08), 0.022, 'armor2', 1, 6)
        edge = bp(B, pre + 'gE' + side, mx([(0.05, 0.25), (0.05, 0.36)], sx), mx([(0.085, 0.26), (0.085, 0.36)], sx), 0.07, 0.03, 'rust', 1, 3, bev=0.003)
        edge2 = bp(B, pre + 'gE' + side, mx([(0.05, 0.48), (0.05, 0.59)], sx), mx([(0.085, 0.48), (0.085, 0.58)], sx), 0.07, 0.03, 'rust', 1, 3, bev=0.003)
        p = join([under, top, keel, edge, edge2], 'guard.' + side)
        K.set_origin(p, (sx * 0.13, CORE[1], 0.37))
        K.plate(p, 'guard.' + side, 'chest', 'torso', 1 if sx > 0 else 2)
        plates.append(p)

    # ---- chest.L / chest.R: layered pectoral: silver under-layer flange, two white top plates (inner
    # pectoral overlapping a lower outer lateral plate: a real step), a silver trapezius plate sloping
    # over the top toward the neck, a flank plate under the arm. Overlaps the top of the core guards.
    for sx, side in ((1, 'L'), (-1, 'R')):
        under = bp(B, pre + 'cU' + side,
                   mx([(0.03, 0.575), (0.03, 0.93)], sx),
                   mx([(0.95, 0.64), (1.2, 0.7), (1.25, 0.82), (1.0, 0.94)], sx),
                   (0.05, 0.02), 0.03, 'armor2', 7, 5)
        pecA = bp(B, pre + 'cA' + side,
                  mx([(0.06, 0.605), (0.06, 0.915)], sx),
                  mx([(0.58, 0.655), (0.66, 0.785), (0.62, 0.915)], sx),
                  (0.09, 0.055), 0.036, 'armor', 5, 5)
        pecB = bp(B, pre + 'cB' + side,
                  mx([(0.63, 0.675), (0.71, 0.79), (0.67, 0.9)], sx),
                  mx([(1.04, 0.72), (1.1, 0.81), (0.92, 0.9)], sx),
                  (0.07, 0.045), 0.032, 'armor', 4, 4)
        trap = bp(B, pre + 'cP' + side,
                  mx([(0.12, 0.905), (0.2, 1.0)], sx),
                  mx([(1.25, 0.88), (1.05, 0.975)], sx),
                  0.03, 0.026, 'armor2', 6, 2)
        flank = bp(B, pre + 'cF' + side,
                   mx([(1.15, 0.5), (1.28, 0.66)], sx),
                   mx([(1.6, 0.48), (1.58, 0.64)], sx),
                   0.022, 0.026, 'armor2', 3, 3)
        p = join([under, pecA, pecB, trap, flank], 'chest.' + side)
        K.set_origin(p, (sx * 0.26 * W, 0.76, 0.3))
        K.plate(p, 'chest.' + side, 'chest', 'torso', 0)
        plates.append(p)

    # ---- collar (chestOuter): rear gorget ring (two layers), open at the front
    def collarP(s, t, off):
        R = 0.2 + 0.05 * (1.02 - t) + off
        return (R * math.sin(s) * W ** 0.5, t, -0.03 + R * 0.92 * math.cos(s))
    ring1 = patch(pre + 'colA', collarP, [(0.75, 0.85), (0.75, 0.95)], [(2 * PI - 0.75, 0.85), (2 * PI - 0.75, 0.95)], 0.0, 0.026, 'armor2', 12, 1, ks=0.2)
    ring2 = patch(pre + 'colB', collarP, [(1.25, 0.88), (1.45, 1.01)], [(2 * PI - 1.25, 0.88), (2 * PI - 1.45, 1.01)], 0.03, 0.026, 'armor', 9, 2, ks=0.2)
    col = join([ring1, ring2], 'collar')
    K.set_origin(col, (0, 0.95, -0.03))
    K.plate(col, 'collar', 'chestOuter', 'torso', 1)
    plates.append(col)

    # ---- back carapace: white shell with angled vent cuts + raised silver spine cover
    sh = bp(B, pre + 'bk', [(PI - 1.05, 0.5), (PI - 1.28, 0.74), (PI - 1.0, 0.94)], [(PI + 1.05, 0.5), (PI + 1.28, 0.74), (PI + 1.0, 0.94)],
            0.05, 0.032, 'armor', 10, 6, offf=lambda u, v: 0.02 * math.sin(PI * v) * math.sin(PI * u), bev=0)
    for sx in (1, -1):
        for i in range(3):
            y = 0.58 + i * 0.055
            ct = K.box(pre + 'vent', (0.12, 0.022, 0.3), (sx * 0.2 * W, y, -0.3), 'frame', None, (0.0, 0, sx * 0.25))
            K.cut(sh, ct)
    bevel(sh, 0.005, 1, 40)
    spine = bp(B, pre + 'bks', [(PI - 0.2, 0.52), (PI - 0.14, 0.93)], [(PI + 0.2, 0.52), (PI + 0.14, 0.93)], 0.085, 0.03, 'armor2', 2, 5)
    vgl = []
    for sx in (1, -1):
        vgl.append(boxr(pre + 'vfin', (0.15, 0.14, 0.02), (sx * 0.2 * W, 0.635, -0.24 - 0.01 * W), 'inner', rot=(0.25, sx * 0.4, 0), bev=0))
    bk = join([sh, spine] + vgl, 'back')
    K.set_origin(bk, (0, 0.71, -0.26))
    K.plate(bk, 'back', 'back', 'back', 0)
    plates.append(bk)

    # ---- pauldrons: two-layer cap hugging the actuator + lames down the outside of the shoulder
    ps = kd['ps']
    for sx, side in ((1, 'L'), (-1, 'R')):
        c = (sx * 0.58, 0.78, 0.0)
        rx, ry, rz = 0.2 * ps, 0.17 * ps, 0.22 * ps

        def capP(b, a, off, c=c, rx=rx, ry=ry, rz=rz, sx=sx):
            ridge = 1 + 0.07 * gauss(b / 0.28) * sstep(-0.5, 0.3, a)
            r = 1 + off / 0.2
            return (c[0] + sx * rx * r * ridge * math.sin(a) * math.cos(b), c[1] + ry * r * ridge * math.cos(a) * math.cos(b), c[2] + rz * r * math.sin(b))
        capU = patch(pre + 'pU' + side, capP, [(-1.05, -0.6), (-1.12, 0.6), (-1.0, 1.36)], [(1.05, -0.6), (1.12, 0.6), (1.0, 1.36)], 0.0, 0.028, 'armor2', 8, 6, ks=0.22, kt=0.2)
        capT = patch(pre + 'pT' + side, capP, [(-0.9, -0.45), (-1.0, 0.5), (-0.78, 1.18)], [(0.9, -0.45), (1.0, 0.5), (0.78, 1.18)], 0.026, 0.03, 'armor', 8, 6, ks=0.22, kt=0.2)
        lames = []
        for i in range(kd['lames']):
            a0 = 1.3 + i * 0.27
            w0 = 0.84 - i * 0.07
            lames.append(patch(pre + 'pL' + side, capP, [(-w0, a0), (-w0 + 0.04, a0 + 0.31)], [(w0, a0), (w0 - 0.04, a0 + 0.31)],
                               (0.028 + i * 0.02, 0.048 + i * 0.02), 0.022, 'armor' if i % 2 else 'armor2', 6, 1, ks=0.22, kt=0.2))
        p = join([capU, capT] + lames, 'shoulder.' + side)
        K.set_origin(p, (sx * 0.64, 0.86, 0.0))
        K.plate(p, 'shoulder.' + side, 'shoulder', 'torso', 0 if sx > 0 else 1)
        plates.append(p)

    # ---- abdomen: three overlapping lames (upper overlaps lower), wrapping the flanks
    lam = []
    for i, (y0, y1) in enumerate([(0.07, 0.16), (0.13, 0.22), (0.19, 0.29)]):
        lam.append(bp(B, pre + 'ab', [(-1.2 + i * 0.05, y0), (-1.15 + i * 0.05, y1)], [(1.2 - i * 0.05, y0), (1.15 - i * 0.05, y1)],
                      (0.05 + i * 0.01, 0.02 + i * 0.01), 0.026, 'armor' if i != 1 else 'armor2', 10, 1))
    ab = join(lam, 'abdomen')
    K.set_origin(ab, (0, 0.2, 0.18))
    K.plate(ab, 'abdomen', 'pelvis', 'torso', 1)
    plates.append(ab)

    # ---- skirt: angular front tasset (chevron ridge) over a silver hanger band
    if kd['skirt']:
        def skP(s, t, off):
            z = 0.19 * B.D + 0.03 - 0.1 * (0.06 - t) - 0.16 * abs(s) + off
            return (s * W ** 0.5, t, z)
        s1 = patch(pre + 'sk1', skP, [(-0.08, -0.17), (-0.15, 0.07)], [(0.08, -0.17), (0.15, 0.07)], 0.0, 0.026, 'armor', 6, 5, ks=1, kt=1)
        s2 = patch(pre + 'sk2', skP, [(-0.19, -0.02), (-0.19, 0.09)], [(0.19, -0.02), (0.19, 0.09)], -0.026, 0.024, 'armor2', 8, 2, ks=1, kt=1)
        s3 = patch(pre + 'sk3', skP, [(-0.05, -0.16), (-0.065, -0.12)], [(0.05, -0.16), (0.065, -0.12)], 0.02, 0.012, 'rust', 4, 1, ks=1, kt=1, bev=0.003)
        sk = join([s1, s2, s3], 'skirt')
        K.set_origin(sk, (0, 0.06, 0.2))
        K.plate(sk, 'skirt', 'pelvis', 'torso', 0)
        plates.append(sk)
    return plates


def build_torso(kind):
    kd = KINDS[kind]
    seg = K.segment('torso_' + kind)
    B = Body(kd['W'], kd['D'])
    pre = kind[0] + '_'
    fr = torso_frame(seg, B, kd, pre)
    hp, glow, cell = core_housing(seg, B, pre)
    if '--dbg' in sys.argv and kind == 'std':
        dg = bpy.context.evaluated_depsgraph_get()
        for o in fr + hp:
            me = o.evaluated_get(dg).to_mesh()
            print('PART', o.name, sum(len(p.vertices) - 2 for p in me.polygons))
    frame = join(fr + hp, 'frame_' + kind)
    glowo = join(glow, 'glow_' + kind)
    cell.name = 'corecell_' + kind
    for o in [frame, glowo, cell]:
        parent_local(o, seg)
    for p in torso_armour(B, kd, pre):
        parent_local(p, seg)
    # anchors (sockets) for checks
    for nm, at in (('core', CORE), ('back', BACK), ('neck', HEAD)):
        K.node(nm, at, seg)
    return seg


# ================================================================== heads
def eyes_node(seg, at, objs):
    e = K.node('eyes', at, seg)
    o = join(objs, 'eyes_' + seg.name)
    # parent under the node (local = world - node position; the segment sits at the origin now)
    w = o.matrix_world.copy()
    o.parent = e
    o.matrix_parent_inverse = Matrix.Identity(4)
    o.matrix_basis = Matrix.Translation(-G(*at)) @ w
    return e


def smooth_sphere(name, at, r, material, seg=12, rings=6):
    o = K.sphere(name, 1, at, material, None, r, seg, rings)
    bake_xform(o)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def visor(name, at, r, h, arc, material='eye', seg=10, t=0.01):
    """Curved band (lathe arc about the vertical axis through `at`, facing +Z)."""
    return lathe(name, [(r - t, -h / 2), (r, -h / 2), (r, h / 2), (r - t, h / 2)], seg, at, 'y', material, bev=0, arc=(-arc, arc))


def cylP(cz, R):
    """Vertical cylinder (axis Y through z = cz): s = angle from +Z (rad, + = toward +X), t = y."""
    def P(s, t, off):
        r = R + off
        return (r * math.sin(s), t, cz + r * math.cos(s))
    return P


def ear(p, sx, at, r=0.042, L=0.05):
    """Side comm / sensor module on the helmet (a mechanical joint-like pod along X)."""
    x0 = at[0] if sx > 0 else at[0] - L
    return [lathe(p + 'ear', [(0.0, 0.0), (r, 0.0), (r + 0.006, 0.012), (r + 0.006, L - 0.012), (r, L), (0.0, L)], 12, (x0, at[1], at[2]), 'x', 'frame'),
            lathe(p + 'earr', [(r * 0.45, 0.0), (r * 0.8, 0.0), (r * 0.8, 0.008), (r * 0.45, 0.008)], 12, (at[0] + sx * L if sx > 0 else at[0] - L - 0.008, at[1], at[2]), 'x', 'trim', bev=0)]


def head_warden():
    """Guard: elongated, flat-topped helmet swept back over a curved dark face mask with a visor slit,
    side comm modules, angular jaw guards sweeping back, low graphite crest. (head.helmet / head.cheeks)"""
    seg = K.segment('head_warden')
    p = 'hw_'
    fr = [lathe(p + 'neck', [(0.0, 0.0), (0.055, 0.0), (0.05, 0.1), (0.0, 0.1)], 10, (0, 0.0, 0), 'y', 'frame', bev=0),
          lathe(p + 'nr', [(0.05, 0.0), (0.075, 0.006), (0.075, 0.022), (0.05, 0.028)], 12, (0, 0.03, 0), 'y', 'inner', bev=0),
          smooth_sphere(p + 'skull', (0, 0.19, -0.02), (0.115, 0.1, 0.13), 'inner')]
    # curved face mask (graphite) with an angular chin, recessed visor channel
    mP = cylP(-0.02, 0.135)
    fr.append(patch(p + 'mask', mP, [(-0.6, 0.085), (-0.72, 0.17), (-0.62, 0.27)], [(0.6, 0.085), (0.72, 0.17), (0.62, 0.27)], 0.0, 0.03, 'frame', 8, 4, ks=0.14, bev=0.004))
    fr.append(patch(p + 'chan', mP, [(-0.62, 0.188), (-0.62, 0.232)], [(0.62, 0.188), (0.62, 0.232)], 0.006, 0.012, 'inner', 8, 1, ks=0.14, bev=0))
    for sx in (1, -1):
        fr += ear(p, sx, (sx * 0.125, 0.19, -0.03))
    # mouth vent slots (dark) on the mask
    fr.append(patch(p + 'vent', mP, [(-0.2, 0.11), (-0.2, 0.15)], [(0.2, 0.11), (0.2, 0.15)], 0.004, 0.01, 'inner', 3, 1, ks=0.14, bev=0))
    frame = join(fr, 'hw_frame')
    parent_local(frame, seg)
    eye = visor(p + 'eye', (0, 0.21, -0.02), 0.147, 0.016, 0.5)
    eyes_node(seg, (0, 0.21, 0.125), [eye])
    # helmet: flat-topped superellipsoid, brow edge low at the front, sides swept back behind the mask
    hP = sellP((0, 0.215, -0.035), (0.14, 0.135, 0.18), 0.62)
    edgeF = [(1.25, -2.35), (1.2, -1.75), (0.78, -1.25), (0.5, -0.6), (0.44, 0.0), (0.5, 0.6), (0.78, 1.25), (1.2, 1.75), (1.25, 2.35)]
    edgeB = [(2.55, -2.35), (2.85, -1.3), (2.98, 0.0), (2.85, 1.3), (2.55, 2.35)]
    shellH = patch(p + 'helm', hP, edgeF, edgeB, 0.0, 0.022, 'armor', 6, 12, ks=0.17, kt=0.17)
    brow = patch(p + 'brow', hP, [(0.36, -0.95), (0.36, 0.95)], [(0.56, -1.05), (0.56, 1.05)], 0.018, 0.026, 'armor2', 2, 8, ks=0.17, kt=0.17)
    crest = patch(p + 'crest', hP, [(0.55, -0.09), (0.55, 0.09)], [(2.5, -0.07), (2.5, 0.07)], 0.02, 0.02, 'rust', 8, 1, ks=0.17, kt=0.17,
                  offf=lambda u, v: 0.012 * math.sin(PI * min(1.0, u * 1.3)))
    nape = patch(p + 'nape', hP, [(2.2, -2.5), (2.2, 2.5)], [(2.7, -2.8), (2.7, 2.8)], 0.02, 0.02, 'armor2', 2, 8, ks=0.17, kt=0.17)
    hel = join([shellH, brow, crest, nape], 'head.helmet')
    K.set_origin(hel, (0, 0.34, 0))
    K.plate(hel, 'head.helmet', 'headOuter', 'head', 1)
    parent_local(hel, seg)
    # jaw guards: angular plates on a larger cylinder, top edge sweeping back, chin plate between
    jP = cylP(-0.03, 0.155)
    ch = []
    for sx in (1, -1):
        ch.append(patch(p + 'jaw', jP, mx([(0.42, 0.07), (0.52, 0.17)], sx), mx([(1.35, 0.1), (1.3, 0.2)], sx), 0.0, 0.022, 'armor', 4, 3, ks=0.15))
    ch.append(patch(p + 'chin', jP, [(-0.4, 0.06), (-0.34, 0.12)], [(0.4, 0.06), (0.34, 0.12)], -0.004, 0.024, 'armor2', 4, 1, ks=0.15))
    chk = join(ch, 'head.cheeks')
    K.set_origin(chk, (0, 0.13, 0.08))
    K.plate(chk, 'head.cheeks', 'headOuter', 'head', 0)
    parent_local(chk, seg)
    return seg


def head_sentinel():
    """Surveillance: long, low aerodynamic shell with a recessed single optic, angular side sensor
    blades, rear fin, short mast. (head.shell)"""
    seg = K.segment('head_sentinel')
    p = 'hs_'
    fr = [lathe(p + 'neck', [(0.0, 0.0), (0.05, 0.0), (0.045, 0.1), (0.0, 0.1)], 10, (0, 0.0, 0), 'y', 'frame', bev=0),
          lathe(p + 'nr', [(0.05, 0.0), (0.1, 0.0), (0.108, 0.016), (0.1, 0.03), (0.05, 0.03)], 12, (0, 0.05, 0), 'y', 'trim', bev=0),
          smooth_sphere(p + 'skull', (0, 0.19, -0.03), (0.11, 0.095, 0.14), 'inner'),
          # optic: socket ring + short barrel, the lens sits recessed
          lathe(p + 'barrel', [(0.0, 0.0), (0.07, 0.0), (0.076, 0.02), (0.072, 0.07), (0.0, 0.07)], 14, (0, 0.19, 0.09), 'z', 'frame'),
          lathe(p + 'bez', [(0.05, 0.0), (0.082, 0.0), (0.088, 0.012), (0.082, 0.024), (0.054, 0.024)], 14, (0, 0.19, 0.155), 'z', 'trim'),
          lathe(p + 'iris', [(0.036, 0.0), (0.052, 0.0), (0.052, 0.01), (0.036, 0.01)], 12, (0, 0.19, 0.16), 'z', 'inner', bev=0),
          cylAB(p + 'mast', (-0.08, 0.27, -0.12), (-0.1, 0.42, -0.15), 0.008, 'trim', 6, bev=0)]
    frame = join(fr, 'hs_frame')
    parent_local(frame, seg)
    lens = lathe(p + 'lens', [(0.0, 0.0), (0.04, 0.0), (0.04, 0.008), (0.024, 0.014), (0.0, 0.016)], 14, (0, 0.19, 0.162), 'z', 'eye', bev=0)
    side = []
    for sx in (1, -1):
        side.append(boxr(p + 'sl' + str(sx), (0.012, 0.012, 0.05), (sx * 0.142, 0.2, 0.055), 'eye', rot=(0, sx * 0.35, 0), bev=0))
    eyes_node(seg, (0, 0.19, 0.17), [lens] + side)
    hP = sellP((0, 0.2, -0.03), (0.135, 0.125, 0.185), 0.72)
    edgeF = [(0.75, -2.5), (0.62, -1.4), (0.55, 0.0), (0.62, 1.4), (0.75, 2.5)]
    edgeB = [(2.5, -2.5), (2.8, -1.3), (2.95, 0.0), (2.8, 1.3), (2.5, 2.5)]
    main = patch(p + 'dome', hP, edgeF, edgeB, 0.0, 0.022, 'armor', 6, 12, ks=0.17, kt=0.17)
    band = patch(p + 'band', hP, [(0.5, -2.0), (0.5, 2.0)], [(0.68, -2.1), (0.68, 2.1)], 0.018, 0.022, 'armor2', 2, 10, ks=0.17, kt=0.17)
    fin = patch(p + 'fin', hP, [(1.0, -0.06), (1.0, 0.06)], [(2.8, -0.045), (2.8, 0.045)], 0.02, 0.018, 'rust', 8, 1, ks=0.17, kt=0.17,
                offf=lambda u, v: 0.028 * math.sin(PI * u))
    blades = []
    for sx in (1, -1):
        # angular side sensor blade, sweeping back along the temple (holds the side slit sensor)
        blades.append(patch(p + 'blade', hP, mx([(1.0, 1.25), (0.95, 1.75)], sx), mx([(2.1, 1.4), (2.2, 1.85)], sx), 0.02, 0.022, 'armor2', 4, 2, ks=0.17, kt=0.17))
    sh = join([main, band, fin] + blades, 'head.shell')
    K.set_origin(sh, (0, 0.3, -0.02))
    K.plate(sh, 'head.shell', 'headOuter', 'head', 1)
    parent_local(sh, seg)
    return seg


def head_heavy():
    """Heavy: wide low armoured dome sunk into a sloped (inward-leaning) gorget with an angular chin
    guard, heavy brow overhang, raised crest, T visor in a dark face. (head.collar / head.hood)"""
    seg = K.segment('head_heavy')
    p = 'hh_'
    fr = [lathe(p + 'neck', [(0.0, 0.0), (0.085, 0.0), (0.08, 0.12), (0.0, 0.12)], 10, (0, 0.0, 0), 'y', 'frame', bev=0),
          smooth_sphere(p + 'skull', (0, 0.2, 0.0), (0.15, 0.115, 0.15), 'inner'),
          boxr(p + 'face', (0.22, 0.11, 0.06), (0, 0.215, 0.12), 'frame', bev=0.015)]
    for sx in (1, -1):
        fr += ear(p, sx, (sx * 0.15, 0.2, -0.02), 0.05, 0.04)
    frame = join(fr, 'hh_frame')
    parent_local(frame, seg)
    e1 = boxr(p + 'e1', (0.19, 0.022, 0.015), (0, 0.235, 0.153), 'eye', bev=0)
    e2 = boxr(p + 'e2', (0.022, 0.07, 0.015), (0, 0.195, 0.153), 'eye', bev=0)
    eyes_node(seg, (0, 0.225, 0.155), [e1, e2])

    def gP(s, t, off):
        R = 0.28 - 0.38 * t + off  # leans inward toward the top
        return (R * math.sin(s), t, -0.01 + R * 0.92 * math.cos(s))
    g1 = patch(p + 'g1', gP, [(0.5, 0.0), (0.55, 0.19)], [(2 * PI - 0.5, 0.0), (2 * PI - 0.55, 0.19)], 0.0, 0.03, 'armor', 14, 2, ks=0.25)
    g2 = patch(p + 'g2', gP, [(1.1, 0.0), (1.25, 0.11)], [(2 * PI - 1.1, 0.0), (2 * PI - 1.25, 0.11)], 0.028, 0.026, 'armor2', 10, 1, ks=0.25)
    chin = []
    for sx in (1, -1):
        chin.append(patch(p + 'chin', gP, mx([(0.08, -0.01), (0.12, 0.13)], sx), mx([(0.62, 0.0), (0.66, 0.17)], sx), 0.012, 0.028, 'armor2', 3, 2, ks=0.25))
    col = join([g1, g2] + chin, 'head.collar')
    K.set_origin(col, (0, 0.1, 0))
    K.plate(col, 'head.collar', 'headOuter', 'head', 0)
    parent_local(col, seg)
    hP = sellP((0, 0.25, -0.02), (0.19, 0.13, 0.2), 0.7)
    edgeF = [(0.6, -2.1), (0.46, -1.0), (0.44, 0.0), (0.46, 1.0), (0.6, 2.1)]
    edgeB = [(2.6, -2.1), (2.8, -1.0), (2.9, 0.0), (2.8, 1.0), (2.6, 2.1)]
    dome = patch(p + 'dome', hP, edgeF, edgeB, 0.0, 0.03, 'armor', 6, 12, ks=0.2, kt=0.2)
    crest = patch(p + 'crest', hP, [(0.42, -0.2), (0.42, 0.2)], [(2.6, -0.15), (2.6, 0.15)], 0.028, 0.028, 'armor2', 8, 2, ks=0.2, kt=0.2,
                  offf=lambda u, v: 0.02 * math.sin(PI * min(1.0, u * 1.25)))
    brow = patch(p + 'brow', hP, [(0.36, -1.15), (0.36, 1.15)], [(0.54, -1.25), (0.54, 1.25)], 0.028, 0.03, 'rust', 2, 8, ks=0.2, kt=0.2)
    hood = join([dome, crest, brow], 'head.hood')
    K.set_origin(hood, (0, 0.33, -0.02))
    K.plate(hood, 'head.hood', 'headOuter', 'head', 1)
    parent_local(hood, seg)
    return seg


# ================================================================== build + layout for preview / AO
segs = {k: build_torso(k) for k in ('light', 'std', 'heavy')}
heads = {'sentinel': head_sentinel(), 'warden': head_warden(), 'heavy': head_heavy()}
# spread segments so AO does not bleed between variants (glb.ts ignores the segment transform)
X = {'light': -1.9, 'std': 0.0, 'heavy': 2.0}
for k, s in segs.items():
    s.location = G(X[k], 0, 0)
for (hk, tk) in (('sentinel', 'light'), ('warden', 'std'), ('heavy', 'heavy')):
    heads[hk].location = G(X[tk], HEAD[1], 0)

preview = '--no-preview' not in sys.argv
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and not o.get('pd_cutter'):
        autosharp(o, 28)
# AO: short distance (only real crevices / under-layers darken) and a higher floor than pdkit's
# default, so the white shell stays white and the AO reads as contact shadow in the seams
for o in list(bpy.context.scene.objects):
    if o.get('pd_cutter'):
        o.hide_render = True
K.bake_ao(distance=0.06, samples=32)
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and not o.get('pd_cutter'):
        ca = o.data.color_attributes['ao']
        for d in ca.data:
            raw = min(1.0, max(0.0, (d.color[0] - 0.42) / 0.58))
            v = 0.5 + 0.5 * raw ** 0.8
            d.color = (v, v, v, 1.0)
K.finish('upper_guard', ao=False, preview=False)
if preview:
    K.render_preview('upper_guard')
    from pdkit_upper import cylAB as _c
    # preview-only stand-in limbs (added AFTER export: never in the GLB) to judge proportions
    dummies = {}
    for k, s_ in segs.items():
        x0 = X[k]
        d = []
        for sx in (1, -1):
            d.append(_c('dU', (x0 + sx * 0.64, 0.7, 0), (x0 + sx * 0.67, 0.36, 0.03), 0.075, 'part2', 12))
            d.append(_c('dF', (x0 + sx * 0.67, 0.36, 0.03), (x0 + sx * 0.66, 0.02, 0.14), 0.065, 'part2', 12))
            d.append(_c('dT', (x0 + sx * 0.14, -0.1, 0), (x0 + sx * 0.16, -0.56, 0.02), 0.09, 'part2', 12))
            d.append(_c('dS', (x0 + sx * 0.16, -0.56, 0.02), (x0 + sx * 0.16, -1.0, -0.02), 0.07, 'part2', 12))
        d.append(_c('dP', (x0, -0.02, 0), (x0, -0.16, 0), 0.17, 'part2', 12))
        dummies[k] = d
    V = {'front': (0, 0.08, 1), 'q34': (0.75, 0.3, 0.65), 'side': (1, 0.05, 0), 'back': (-0.3, 0.15, -1), 'game45': (0.45, 1.25, 0.9)}
    pairs = (('light', 'sentinel'), ('std', 'warden'), ('heavy', 'heavy'))
    def mesh_desc(root):
        out = []
        for o in root.children_recursive:
            if o.type == 'MESH':
                out.append(o)
        return out
    for tk, hk in pairs:
        objs = mesh_desc(segs[tk]) + mesh_desc(heads[hk])
        if tk == 'std' or '--all' in sys.argv:
            closeup('ug', objs + dummies[tk], V, tk)
            bare = [o for o in objs if not o.get('pd_tag')]
            closeup('ug', bare + dummies[tk], {'front': V['front'], 'q34': V['q34']}, tk + '_bare')
        closeup('ug', mesh_desc(heads[hk]), {'front': (0, 0.1, 1), 'q34': (0.8, 0.25, 0.6), 'side': (1, 0.05, 0)}, 'head_' + hk, 600)
