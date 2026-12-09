"""
POWER DIVIDE Phase 10A - upper-city guard exterior (stage 1: torso + heads, stage 2: arms + legs). Owner: agent U.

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

Stage 2 limbs (left side built, right = mirrored copy; '_L' / '_R' suffix because GLTFLoader strips '.'):
  armU_{n,h}_{L,R}   origin = shoulder joint; frame + plate 'upperArm' (zone upperArm, region arm)
  armF_{n,h}_{L,R}   origin = elbow; forearm frame (always), faFull_{n,h}_{L,R} / faLight_{L,R} = plate
                     'forearm' (zone forearm), ecap_{n,h} = plate 'elbowCap' (zone forearm, order 1)
  pelvis             origin = biped pelvis node (waist); plates pelvis.F / pelvis.B (zone pelvis, region legs)
  thigh_{L,R}        origin = hip; plates thighX / thighX.F (zone thigh, region legX)
  shin_{L,R}         origin = knee; plates kneeX (order 1), shinX, shinX.F (order 2) (zone shin)
  foot_{L,R}         origin = ankle (ground at -0.09); plate footX (zone foot)
Limbs are modelled at U0 / F0 / T0 / S0 (0.46 / 0.40 / 0.40 / 0.40 m); upper.ts fits them to each part's
bone length (joint zones rigid, the middle stretched). Draw calls: every plate / frame is folded onto ONE
palette material (pdkit_upper.fold: the second tones become per-vertex factors multiplied into the AO).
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
    (0.40, 0.228, 0.225, 0.085),
    (0.50, 0.268, 0.24, 0.07),   # stage 2: narrower lower chest (V taper, less 'bucket')
    (0.60, 0.332, 0.248, 0.05),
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


def mt(pts, sx):
    """Mirror (polar, roll) points of a sellP surface: the side is the roll sign."""
    return [(s, t * sx) for (s, t) in pts]


# ================================================================== inner frame
def torso_frame(seg, B, kd, pre):
    k = kd['k']
    parts = []
    # under-layer hull (graphite): upper rib hull all round, lower flanks; the front below the chest is
    # the open core bay (housing below)
    parts.append(bp(B, pre + 'hullU', [(-PI + 0.01, 0.56), (-PI + 0.01, 1.02)], [(PI - 0.01, 0.56), (PI - 0.01, 1.02)], -0.03, 0.02, 'frame', 16, 4, bev=0))
    # shoulder deck closing the top of the hull around the neck column
    def deckP(s, t, off):
        a, b, c = B.sec(1.02)
        return (t * (a - 0.03) * math.sin(s), 1.015 + off, c + t * (b - 0.03) * math.cos(s))
    parts.append(patch(pre + 'deck', deckP, [(-PI, 0.4), (-PI, 1.0)], [(PI, 0.4), (PI, 1.0)], 0.0, 0.02, 'frame', 12, 1, ks=0.2, bev=0))
    for sx in (1, -1):
        parts.append(bp(B, pre + 'hullS', mx([(0.62, 0.2), (0.62, 0.58)], sx), mx([(PI, 0.2), (PI, 0.58)], sx), -0.035, 0.02, 'frame', 5, 3, bev=0))
    # sternum keel + rib ridges on the hull (real raised structure, visible in plate gaps)
    for y in (0.64, 0.75):
        for sx in (1, -1):
            parts.append(bp(B, pre + 'rib', mx([(0.18, y - 0.012), (0.18, y + 0.012)], sx), mx([(1.3, y - 0.03), (1.3, y - 0.006)], sx), -0.008, 0.024, 'inner', 6, 1, bev=0))
    parts.append(bp(B, pre + 'keel', [(-0.12, 0.52), (-0.08, 0.93)], [(0.12, 0.52), (0.08, 0.93)], 0.0, 0.035, 'frame', 3, 5, bev=0.006))
    # (spine column: inside the closed hull, never visible -> not modelled)
    # waist drum (pelvis joint) + bearing rings
    parts.append(lathe(pre + 'waist', [(0.0, -0.04), (0.12 * k, -0.04), (0.135 * k, -0.02), (0.135 * k, 0.07), (0.12 * k, 0.09), (0.0, 0.09)], 12, (0, 0, 0), 'y', 'frame'))
    parts.append(lathe(pre + 'wring', [(0.13 * k, 0.0), (0.15 * k, 0.005), (0.15 * k, 0.025), (0.13 * k, 0.03)], 12, (0, 0.025, 0), 'y', 'trim', bev=0))
    # segmented abdomen column (flex section): stacked discs narrowing to the waist
    for i, (y, r) in enumerate([(0.13, 0.135), (0.21, 0.152), (0.29, 0.17)]):
        parts.append(lathe(pre + 'abd', [(0.03, -0.022), (r * k, -0.022), (r * k + 0.012, 0.0), (r * k, 0.022), (0.03, 0.022)], 9, (0, y, -0.01), 'y', 'inner' if i % 2 else 'frame', bev=0))
    # abdominal rams (waist -> housing flanks)
    for sx in (1, -1):
        parts += ram(pre + 'aram', (sx * 0.1 * k, 0.05, 0.06), (sx * 0.17, 0.33, 0.17), 0.024 * k, 'frame', 'rod')
    # neck column + bearing
    parts.append(lathe(pre + 'neck', [(0.0, 0.0), (0.075 * k, 0.0), (0.07 * k, 0.1), (0.06 * k, 0.12), (0.0, 0.12)], 10, (0, 0.88, -0.01), 'y', 'frame', bev=0))
    parts.append(lathe(pre + 'nring', [(0.07, 0.0), (0.1, 0.006), (0.1, 0.026), (0.07, 0.032)], 10, (0, 0.9, -0.01), 'y', 'trim', bev=0))
    # clavicle yoke: neck base -> shoulder actuator (tapered beam), actuator drum + bearing ring
    for sx in (1, -1):
        parts.append(prism(pre + 'clav', mx([(0.06, 0.86), (0.36, 0.79), (0.44, 0.8), (0.44, 0.86), (0.36, 0.88), (0.08, 0.93)], sx), 0.11 * k, 'xy', (0, 0, -0.01), 'frame', bev=0.008, seg=1))
        x0 = 0.43 if sx > 0 else -0.58
        parts.append(lathe(pre + 'act', [(0.0, 0.0), (0.105 * k, 0.0), (0.115 * k, 0.02), (0.115 * k, 0.13), (0.105 * k, 0.15), (0.0, 0.15)] if sx > 0 else
                           [(0.0, 0.0), (0.105 * k, 0.0), (0.115 * k, 0.02), (0.115 * k, 0.13), (0.105 * k, 0.15), (0.0, 0.15)][::-1], 10, (x0, 0.74, 0.0), 'x', 'frame'))
        parts.append(lathe(pre + 'actr', [(0.06, 0.0), (0.095, 0.0), (0.1, 0.012), (0.1, 0.03), (0.06, 0.03)], 12, (0.585 if sx > 0 else -0.615, 0.74, 0.0), 'x', 'trim', bev=0))
        # deltoid ram: rib hull -> actuator (working joint)
        parts += ram(pre + 'dram', (sx * 0.26 * B.W, 0.56, 0.1), (sx * 0.47, 0.7, 0.09), 0.02, 'frame', 'rod')
        # stage 2: lat actuator down the flank (waist side -> under the shoulder) with its lugs, and a
        # cable bundle from the core housing round the flank to the back (visible under the arm)
        a0, a1 = B.P(sx * 1.5, 0.2, 0.03), B.P(sx * 1.62, 0.56, 0.03)
        parts += ram(pre + 'lram', a0, a1, 0.021, 'frame', 'rod')
        for i, dz in enumerate((0.0,)):
            parts.append(tube(pre + 'fcab', [B.P(sx * 0.95, 0.3 + dz, 0.0), B.P(sx * 1.35, 0.38 + dz, 0.02), B.P(sx * 1.9, 0.47 + dz, 0.02), B.P(sx * 2.35, 0.55 + dz, -0.005)],
                              0.012, 'inner' if i else 'rubber', 3, 6))
    # back mount bracket (back socket) + strut to the spine
    parts.append(boxr(pre + 'bmount', (0.2, 0.18, 0.05), (BACK[0], BACK[1], -0.27), 'frame', bev=0.01, seg=1))
    parts.append(lathe(pre + 'bring', [(0.04, 0.0), (0.06, 0.0), (0.06, 0.02), (0.04, 0.02)], 10, (0, BACK[1], -0.315), 'z', 'trim', bev=0))
    return parts


def core_housing(seg, B, pre):
    """Deep cup housing at the core socket, clamp ring, energy conduits (core material) up to the
    shoulders, built-in core cell (the pdCore mesh) at the back of the cup."""
    cx, cy, cz = CORE
    parts = []
    # cup: outer wall + rim lip (open front), back plate
    parts.append(lathe(pre + 'cup', [(0.172, 0.13), (0.184, 0.15), (0.184, 0.28), (0.192, 0.296), (0.184, 0.306), (0.17, 0.304), (0.166, 0.16)], 12, (cx, cy, 0.0), 'z', 'inner'))
    parts.append(lathe(pre + 'cupb', [(0.0, 0.13), (0.175, 0.13), (0.175, 0.16), (0.0, 0.16)], 10, (cx, cy, 0.0), 'z', 'inner', bev=0))
    # clamp claws (four) holding the cell
    for i in range(4):
        a = PI / 4 + i * PI / 2
        x, y = cx + math.cos(a) * 0.145, cy + math.sin(a) * 0.145
        parts.append(boxr(pre + 'claw', (0.05, 0.03, 0.1), (x, y, 0.21), 'trim', rot=(0, 0, a), bev=0))
    # glow lip inside the rim (core light reads through the plastron seam)
    glow = [lathe(pre + 'lip', [(0.158, 0.288), (0.17, 0.288), (0.17, 0.298), (0.158, 0.298)], 14, (cx, cy, 0.0), 'z', 'core', bev=0)]
    # conduits from the housing up / out under the chest plates (glow through plate gaps)
    for sx in (1, -1):
        glow.append(tube(pre + 'cond', [(sx * 0.16, cy + 0.1, 0.24), (sx * 0.22, 0.6, 0.27), (sx * 0.3, 0.68, 0.25), (sx * 0.4, 0.72, 0.13)], 0.014, 'core', 3, 6))
        parts.append(tube(pre + 'condj', [(sx * 0.17, cy - 0.12, 0.22), (sx * 0.2, 0.24, 0.18), (sx * 0.1, 0.12, 0.1)], 0.016, 'inner', 2, 6))
    # built-in core cell (rig drives its emissive): deep at the back of the cup
    cell = lathe(pre + 'cell', [(0.0, -0.025), (0.07, -0.025), (0.08, -0.01), (0.08, 0.015), (0.06, 0.03), (0.0, 0.035)], 12, (cx, cy, 0.2), 'z', 'core', bev=0)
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
                   (0.035, 0.03), 0.03, 'armor2', 5, 6)
        top = bp(B, pre + 'gT' + side,
                 mx([(0.05, 0.235), (0.05, 0.36), (0.07, 0.38), (0.07, 0.46), (0.05, 0.48), (0.05, 0.6)], sx),
                 mx([(0.5, 0.29), (0.82, 0.38), (0.85, 0.48), (0.74, 0.58)], sx),
                 (0.072, 0.062), 0.034, 'armor', 5, 6)
        keel = bp(B, pre + 'gK' + side, mx([(0.1, 0.25), (0.1, 0.585)], sx), mx([(0.17, 0.27), (0.17, 0.575)], sx), (0.09, 0.08), 0.022, 'armor2', 1, 4)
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
                   (0.05, 0.02), 0.03, 'armor2', 6, 4)
        # inner pectoral as two sub-panels: a recessed seam (silver under-layer + shadow) splits the
        # big smooth chest surface; the lower panel is pulled in at the sternum (less "bucket")
        pecA = bp(B, pre + 'cA' + side,
                  mx([(0.06, 0.77), (0.06, 0.915)], sx),
                  mx([(0.62, 0.785), (0.62, 0.915)], sx),
                  (0.075, 0.055), 0.036, 'armor', 4, 3)
        pecA2 = bp(B, pre + 'cA2' + side,
                   mx([(0.075, 0.6), (0.09, 0.752)], sx),
                   mx([(0.56, 0.655), (0.63, 0.765)], sx),
                   (0.082, 0.072), 0.034, 'armor', 4, 3)
        seam = bp(B, pre + 'cS' + side, mx([(0.1, 0.752), (0.1, 0.772)], sx), mx([(0.6, 0.762), (0.6, 0.782)], sx), 0.058, 0.012, 'rust', 3, 1, bev=0)
        pecB = bp(B, pre + 'cB' + side,
                  mx([(0.63, 0.675), (0.71, 0.79), (0.67, 0.9)], sx),
                  mx([(1.04, 0.72), (1.1, 0.81), (0.92, 0.9)], sx),
                  (0.07, 0.045), 0.032, 'armor', 3, 3)
        trap = bp(B, pre + 'cP' + side,
                  mx([(0.12, 0.905), (0.2, 1.0)], sx),
                  mx([(1.25, 0.88), (1.05, 0.975)], sx),
                  0.03, 0.026, 'armor2', 5, 2)
        # smaller flank plate high under the arm: the lat actuator + cables below stay visible
        flank = bp(B, pre + 'cF' + side,
                   mx([(1.18, 0.58), (1.28, 0.68)], sx),
                   mx([(1.6, 0.57), (1.58, 0.66)], sx),
                   0.022, 0.026, 'armor2', 3, 2)
        p = join([under, pecA, pecA2, seam, pecB, trap, flank], 'chest.' + side)
        K.set_origin(p, (sx * 0.26 * W, 0.76, 0.3))
        K.plate(p, 'chest.' + side, 'chest', 'torso', 0)
        plates.append(p)

    # ---- collar (chestOuter): rear gorget ring (two layers), open at the front
    def collarP(s, t, off):
        R = 0.2 + 0.05 * (1.02 - t) + off
        return (R * math.sin(s) * W ** 0.5, t, -0.03 + R * 0.92 * math.cos(s))
    ring1 = patch(pre + 'colA', collarP, [(0.75, 0.85), (0.75, 0.95)], [(2 * PI - 0.75, 0.85), (2 * PI - 0.75, 0.95)], 0.0, 0.026, 'armor2', 10, 1, ks=0.2)
    ring2 = patch(pre + 'colB', collarP, [(1.25, 0.88), (1.45, 1.01)], [(2 * PI - 1.25, 0.88), (2 * PI - 1.45, 1.01)], 0.03, 0.026, 'armor', 8, 2, ks=0.2)
    col = join([ring1, ring2], 'collar')
    K.set_origin(col, (0, 0.95, -0.03))
    K.plate(col, 'collar', 'chestOuter', 'torso', 1)
    plates.append(col)

    # ---- back carapace: white shell with angled vent cuts + raised silver spine cover
    sh = bp(B, pre + 'bk', [(PI - 1.05, 0.5), (PI - 1.28, 0.74), (PI - 1.0, 0.94)], [(PI + 1.05, 0.5), (PI + 1.28, 0.74), (PI + 1.0, 0.94)],
            0.05, 0.032, 'armor', 8, 5, offf=lambda u, v: 0.02 * math.sin(PI * v) * math.sin(PI * u), bev=0)
    for sx in (1, -1):
        for i in range(2):
            y = 0.58 + i * 0.055
            ct = K.box(pre + 'vent', (0.12, 0.022, 0.3), (sx * 0.2 * W, y, -0.3), 'frame', None, (0.0, 0, sx * 0.25))
            K.cut(sh, ct)
    bevel(sh, 0.005, 1, 40)
    spine = bp(B, pre + 'bks', [(PI - 0.2, 0.52), (PI - 0.14, 0.93)], [(PI + 0.2, 0.52), (PI + 0.14, 0.93)], 0.085, 0.03, 'armor2', 2, 4)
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
        capU = patch(pre + 'pU' + side, capP, [(-1.05, -0.6), (-1.12, 0.6), (-1.0, 1.36)], [(1.05, -0.6), (1.12, 0.6), (1.0, 1.36)], 0.0, 0.028, 'armor2', 6, 4, ks=0.22, kt=0.2)
        capT = patch(pre + 'pT' + side, capP, [(-0.9, -0.45), (-1.0, 0.5), (-0.78, 1.18)], [(0.9, -0.45), (1.0, 0.5), (0.78, 1.18)], 0.026, 0.03, 'armor', 6, 4, ks=0.22, kt=0.2)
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
                      (0.05 + i * 0.01, 0.02 + i * 0.01), 0.026, 'armor' if i != 1 else 'armor2', 8, 1))
    ab = join(lam, 'abdomen')
    K.set_origin(ab, (0, 0.2, 0.18))
    K.plate(ab, 'abdomen', 'pelvis', 'torso', 1)
    plates.append(ab)

    # ---- skirt: angular front tasset (chevron ridge) over a silver hanger band
    if kd['skirt']:
        def skP(s, t, off):
            z = 0.19 * B.D + 0.03 - 0.1 * (0.06 - t) - 0.16 * abs(s) + off
            return (s * W ** 0.5, t, z)
        s1 = patch(pre + 'sk1', skP, [(-0.08, -0.17), (-0.15, 0.07)], [(0.08, -0.17), (0.15, 0.07)], 0.0, 0.026, 'armor', 5, 4, ks=1, kt=1)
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


def smooth_sphere(name, at, r, material, seg=10, rings=5):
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
    return [lathe(p + 'ear', [(0.0, 0.0), (r, 0.0), (r + 0.006, 0.012), (r + 0.006, L - 0.012), (r, L), (0.0, L)], 10, (x0, at[1], at[2]), 'x', 'frame', bev=0),
            lathe(p + 'earr', [(r * 0.45, 0.0), (r * 0.8, 0.0), (r * 0.8, 0.008), (r * 0.45, 0.008)], 10, (at[0] + sx * L if sx > 0 else at[0] - L - 0.008, at[1], at[2]), 'x', 'trim', bev=0)]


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
    # stage 2: angular temple plates sweeping back above the comm pods + a second rear lame
    temples = []
    for sx in (1, -1):
        temples.append(patch(p + 'tmp', hP, mt([(0.95, 1.08), (1.0, 1.42)], sx), mt([(2.25, 1.2), (2.15, 1.5)], sx), 0.022, 0.022, 'armor2', 5, 2, ks=0.17, kt=0.17))
    nape2 = patch(p + 'nape2', hP, [(2.55, -2.6), (2.55, 2.6)], [(2.85, -2.75), (2.85, 2.75)], 0.036, 0.018, 'armor', 1, 6, ks=0.17, kt=0.17)
    hel = join([shellH, brow, crest, nape, nape2] + temples, 'head.helmet')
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
          # stage 2 optic: a wide angular visor cowl (no round camera ball) with a dark recessed face,
          # a horizontal scan slit and one offset main lens
          prism(p + 'cowl', [(-0.082, 0.163), (0.082, 0.163), (0.1, 0.19), (0.082, 0.217), (-0.082, 0.217), (-0.1, 0.19)], 0.075, 'xy', (0, 0, 0.103), 'frame', bev=0.005, seg=1),
          prism(p + 'face', [(-0.07, 0.17), (0.07, 0.17), (0.085, 0.19), (0.07, 0.21), (-0.07, 0.21), (-0.085, 0.19)], 0.012, 'xy', (0, 0, 0.14), 'inner', bev=0),
          lathe(p + 'lring', [(0.018, 0.0), (0.028, 0.0), (0.028, 0.01), (0.018, 0.01)], 10, (0.038, 0.19, 0.144), 'z', 'trim', bev=0),
          cylAB(p + 'mast', (-0.08, 0.27, -0.12), (-0.1, 0.42, -0.15), 0.008, 'trim', 6, bev=0)]
    frame = join(fr, 'hs_frame')
    parent_local(frame, seg)
    lens = join([boxr(p + 'slit', (0.11, 0.014, 0.008), (-0.012, 0.19, 0.148), 'eye', bev=0),
                 lathe(p + 'lens', [(0.0, 0.0), (0.019, 0.0), (0.019, 0.006), (0.01, 0.01), (0.0, 0.011)], 10, (0.038, 0.19, 0.146), 'z', 'eye', bev=0)], 'hs_eye')
    side = []
    for sx in (1, -1):
        side.append(boxr(p + 'sl' + str(sx), (0.012, 0.012, 0.05), (sx * 0.142, 0.2, 0.055), 'eye', rot=(0, sx * 0.35, 0), bev=0))
    eyes_node(seg, (0, 0.19, 0.17), [lens] + side)
    hP = sellP((0, 0.2, -0.03), (0.135, 0.125, 0.185), 0.72)
    edgeF = [(0.75, -2.5), (0.88, -1.5), (0.55, 0.0), (0.88, 1.5), (0.75, 2.5)]
    edgeB = [(2.5, -2.5), (2.8, -1.3), (2.95, 0.0), (2.8, 1.3), (2.5, 2.5)]
    main = patch(p + 'dome', hP, edgeF, edgeB, 0.0, 0.022, 'armor', 6, 12, ks=0.17, kt=0.17)
    band = patch(p + 'band', hP, [(0.78, -2.1), (0.9, -1.5), (0.55, 0.0), (0.9, 1.5), (0.78, 2.1)], [(0.95, -2.2), (1.07, -1.5), (0.72, 0.0), (1.07, 1.5), (0.95, 2.2)],
                 0.018, 0.022, 'armor2', 2, 10, ks=0.17, kt=0.17)
    fin = patch(p + 'fin', hP, [(1.0, -0.06), (1.0, 0.06)], [(2.8, -0.045), (2.8, 0.045)], 0.02, 0.018, 'rust', 8, 1, ks=0.17, kt=0.17,
                offf=lambda u, v: 0.028 * math.sin(PI * u))
    blades = []
    for sx in (1, -1):
        # angular side sensor blade, sweeping back along the temple (holds the side slit sensor)
        blades.append(patch(p + 'blade', hP, mt([(1.0, 1.25), (0.95, 1.75)], sx), mt([(2.1, 1.4), (2.2, 1.85)], sx), 0.02, 0.022, 'armor2', 4, 2, ks=0.17, kt=0.17))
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


# ================================================================== limbs (stage 2)
# Arm: origin = shoulder joint, bone along -Y, front +Z; LEFT side built (outer = +X), right = mirror.
# Modelled at the reference lengths below; upper.ts stretches the middle of each segment to the part's
# real upperLen / foreLen (joint zones move rigidly, so the elbow / wrist always line up).
U0, F0 = 0.46, 0.40
T0, S0, AH = 0.4, 0.4, 0.09


def hub(name, r, x0, x1, y=0.0, z=0.0, mat='frame', seg=10, groove=False):
    """Joint drum along X from x0 to x1 with chamfered rims and a bearing groove."""
    L = x1 - x0
    c = min(0.15 * r, L * 0.2)
    if groove and L > 0.04:
        prof = [(0.0, 0.0), (r - c, 0.0), (r, c), (r, L * 0.4), (r * 0.88, L * 0.45), (r * 0.88, L * 0.55), (r, L * 0.6), (r, L - c), (r - c, L), (0.0, L)]
    else:
        prof = [(0.0, 0.0), (r - c, 0.0), (r, c), (r, L - c), (r - c, L), (0.0, L)]
    return lathe(name, prof, seg, (x0, y, z), 'x', mat, bev=0)


def ring(name, r0, r1, y0, y1, at=(0, 0, 0), mat='frame', seg=8):
    """Collar / bearing ring along Y (inner radius r0, outer r1) from y0 to y1."""
    c = min(0.006, (y1 - y0) * 0.25)
    prof = [(r0, 0.0), (r1 - c, 0.0), (r1, c), (r1, y1 - y0 - c), (r1 - c, y1 - y0), (r0, y1 - y0)]
    return lathe(name, prof, seg, (at[0], at[1] + y0, at[2]), 'y', mat, bev=0)


def bone(name, prof, y0, mat='frame', seg=8):
    """Solid of revolution along Y starting at y0 (prof = [(r, h)] from the bottom up, open ends closed)."""
    full = [(0.0, prof[0][1])] + prof + [(0.0, prof[-1][1])]
    return lathe(name, full, seg, (0, y0, 0), 'y', mat, bev=0)


def clevis(name, cy, size, x, depth=0.022, top=0.13):
    """Fork cheek (side profile, extruded along X at x) around a joint centre at y = cy."""
    s = size
    pts = [(-s * 0.7, cy + top), (s * 0.7, cy + top), (s, cy + 0.02), (s * 0.78, cy - s * 0.65), (0.0, cy - s), (-s * 0.78, cy - s * 0.65), (-s, cy + 0.02)]
    return prism(name, pts, depth, 'zy', (x, 0, 0), 'frame', bev=0.004, seg=1)


def lp(P, name, L, R, off, thick, material, nu, nv, ks=0.13, kt=1.0, **kw):
    return patch(name, P, L, R, off, thick, material, nu, nv, ks=ks, kt=kt, **kw)


def vlame(P, name, s0, sm, s1, top, bot, tip, off, thick, material, nu=4, up=False, ks=0.13, **kw):
    """Lame whose lower (or upper, up=True) edge comes to a point at s = sm (two halves meeting on a
    ridge seam): reads as a shaped armour plate, not a pipe collar."""
    if up:
        a = lp(P, name, [(s0, top), (s0, bot)], [(sm, top + tip), (sm, bot)], off, thick, material, nu, 1, ks=ks, **kw)
        b = lp(P, name, [(sm, top + tip), (sm, bot)], [(s1, top), (s1, bot)], off, thick, material, nu, 1, ks=ks, **kw)
    else:
        a = lp(P, name, [(s0, top), (s0, bot)], [(sm, top), (sm, bot - tip)], off, thick, material, nu, 1, ks=ks, **kw)
        b = lp(P, name, [(sm, top), (sm, bot - tip)], [(s1, top), (s1, bot)], off, thick, material, nu, 1, ks=ks, **kw)
    return [a, b]


def bulge(a):
    """Mid-length swell of a shell patch (offf): muscle / calf volume instead of a straight tube."""
    return lambda u, v: a * math.sin(PI * v)


def plate_obj(objs, name, tag, zone, region, order, pivot, seg):
    p = join(objs, name)
    K.set_origin(p, pivot)
    K.plate(p, tag, zone, region, order)
    parent_local(p, seg)
    return p


def frame_obj(objs, name, seg):
    f = join(objs, name)
    parent_local(f, seg)
    return f


def arm_upper(w):
    """Upper arm (shoulder > elbow): rotator hub, roll collar, humerus with a synthetic muscle bundle,
    elbow clevis, bicep ram in the open front-inner bay; plate = layered white shell (deltoid lame on
    top, elbow lame below, graphite inlay outside)."""
    k = 1.22 if w == 'h' else 1.0
    seg = K.segment(f'armU_{w}_L')
    p = f'ua_{w}L_'
    fr = [hub(p + 'hub', 0.078 * k, -0.02, 0.075, mat='frame'),
          ring(p + 'roll', 0.03, 0.074 * k, -0.125, -0.07, mat='trim'),
          bone(p + 'hum', [(0.042 * k, 0.0), (0.05 * k, 0.12), (0.056 * k, 0.24), (0.05 * k, 0.3)], -U0 + 0.08),
          cylAB(p + 'mus', (0, -0.13, -0.04 * k), (0, -0.36, -0.034 * k), 0.044 * k, 'inner', 6, r2=0.034 * k, bev=0)]
    for sx in (1, -1):
        fr.append(clevis(p + 'clv', -U0, 0.07 * k, sx * 0.079 * k))
    fr.append(boxr(p + 'lug', (0.04, 0.05, 0.05), (-0.055 * k, -0.11, 0.045 * k), 'frame', bev=0.006, seg=1))
    fr += ram(p + 'ram', (-0.058 * k, -0.12, 0.045 * k), (-0.05 * k, -U0 + 0.1, 0.05 * k), 0.017 * k, 'frame', 'rod', seg=6)
    frame_obj(fr, f'ua_{w}L_frame', seg)

    # deltoid / bicep volume high on the arm, tapering hard into the elbow
    rows = [(0.02, 0.13 * k, 0.135 * k, 0.012, 0.0), (-0.09, 0.148 * k, 0.14 * k, 0.016, 0.004), (-0.2, 0.134 * k, 0.124 * k, 0.012, 0.004),
            (-0.32, 0.108 * k, 0.102 * k, 0.004, 0.0), (-0.44, 0.094 * k, 0.094 * k, 0.0, 0.0)]
    P = limbP(rows, 2.4)
    pl = [lp(P, p + 'sh', [(-0.32, -0.07), (-0.42, -0.2), (-0.3, -0.37)], [(4.62, -0.06), (4.5, -0.2), (4.66, -0.37)], 0.0, 0.026, 'armor', 10, 4,
             offf=bulge(0.008)),
          lp(P, p + 'in', [(1.38, -0.15), (1.5, -0.31)], [(1.82, -0.15), (1.7, -0.31)], 0.012, 0.014, 'rust', 1, 2, bev=0.003)]
    # deltoid lame pointing down on the outside, elbow lame pointing up (shaped plates, not collars)
    pl += vlame(P, p + 'dl', -0.6, PI / 2, 4.85, 0.0, -0.09, 0.07, 0.018, 0.022, 'armor2', 5)
    pl += vlame(P, p + 'el', 0.3, PI / 2, 3.5, -0.355, -0.43, 0.05, 0.014, 0.022, 'armor2', 3, up=True)
    if w == 'h':
        pl.append(lp(P, p + 'dl2', [(-0.2, 0.045), (-0.2, -0.03)], [(4.2, 0.045), (4.2, -0.03)], 0.036, 0.022, 'armor', 8, 1))
    plate_obj(pl, f'upperArm_{w}L', 'upperArm', 'upperArm', 'arm', 0, (0, -U0 * 0.42, 0), seg)
    return seg


def arm_fore(w):
    """Forearm frame (elbow > wrist): elbow drum with axle caps outside the clevis, tapered radius core,
    twin wrist rams, rear linkage rod, wrist bearing ring."""
    k = 1.22 if w == 'h' else 1.0
    seg = K.segment(f'armF_{w}_L')
    p = f'fa_{w}L_'
    fr = [hub(p + 'hub', 0.058 * k, -0.067 * k, 0.067 * k),
          bone(p + 'rad', [(0.036 * k, 0.0), (0.042 * k, 0.1), (0.048 * k, 0.24), (0.045 * k, 0.3)], -F0 + 0.05),
          ring(p + 'wr', 0.03, 0.06 * k, -F0 - 0.006, -F0 + 0.034, mat='trim'),
          cylAB(p + 'lnk', (0, -0.06, -0.046 * k), (0, -F0 + 0.06, -0.04 * k), 0.01, 'rod', 6, bev=0)]
    for sx in (1, -1):
        x0 = 0.09 * k if sx > 0 else -0.105 * k
        fr.append(hub(p + 'cap', 0.033 * k, x0, x0 + 0.015 * k, mat='trim', seg=8))
        fr += ram(p + 'wram', (sx * 0.046 * k, -0.08, 0.034 * k), (sx * 0.04 * k, -F0 + 0.05, 0.034 * k), 0.012 * k, 'frame', 'rod', seg=6)
    frame_obj(fr, f'fa_{w}L_frame', seg)
    return seg


def fa_rows(k, slim=1.0):
    # flared below the elbow, slim at the wrist
    return [(-0.02, 0.11 * k * slim, 0.11 * k * slim, 0.0, 0.0), (-0.1, 0.134 * k * slim, 0.128 * k * slim, 0.01, 0.006),
            (-0.22, 0.12 * k * slim, 0.114 * k * slim, 0.006, 0.005), (-0.34, 0.094 * k * slim, 0.09 * k * slim, 0.0, 0.0),
            (-0.42, 0.086 * k * slim, 0.084 * k * slim, 0.0, 0.0)]


def arm_fore_full(w):
    """Full gauntlet plate: white main shell (open on the inner side) over a silver inner splint, cuff
    lame at the elbow, wrist flare lame, raised channel with a glow line on the outside."""
    k = 1.22 if w == 'h' else 1.0
    seg = K.segment(f'faFull_{w}_L')
    p = f'ff_{w}L_'
    P = limbP(fa_rows(k), 2.5)
    pl = [lp(P, p + 'sh', [(-1.0, -0.12), (-1.15, -0.22), (-0.9, -0.34)], [(3.65, -0.12), (3.85, -0.22), (3.6, -0.34)], 0.0, 0.024, 'armor', 10, 4,
             offf=bulge(0.006)),
          lp(P, p + 'sp', [(3.45, -0.12), (3.45, -0.33)], [(5.35, -0.12), (5.35, -0.33)], -0.006, 0.02, 'armor2', 2, 2),
          lp(P, p + 'wf', [(-0.8, -0.335), (-0.85, -0.39)], [(3.5, -0.335), (3.55, -0.39)], 0.012, 0.022, 'armor2', 8, 1)]
    # elbow cuff pointing down along the outside (over the top of the gauntlet)
    pl += vlame(P, p + 'cf', -1.35, PI / 2, 4.05, -0.05, -0.115, 0.06, 0.014, 0.022, 'armor2', 5)
    for s0 in (1.3, 1.7):
        pl.append(lp(P, p + 'rg', [(s0, -0.13), (s0, -0.31)], [(s0 + 0.1, -0.13), (s0 + 0.1, -0.31)], 0.012, 0.02, 'armor', 1, 2, bev=0.003))
    pl.append(lp(P, p + 'gl', [(1.42, -0.14), (1.42, -0.3)], [(1.68, -0.14), (1.68, -0.3)], 0.004, 0.008, 'glow', 1, 2, bev=0))
    plate_obj(pl, f'forearm_{w}L', 'forearm', 'forearm', 'arm', 0, (0, -F0 * 0.5, 0), seg)
    return seg


def arm_fore_light():
    """Light forearm plate: slim outer half-shell + cuff band (the tool body covers the rest)."""
    seg = K.segment('faLight_L')
    p = 'fl_L_'
    P = limbP(fa_rows(1.0, 0.86), 2.5)
    pl = [lp(P, p + 'sh', [(0.15, -0.12), (0.1, -0.3)], [(3.0, -0.12), (3.05, -0.3)], 0.0, 0.022, 'armor', 6, 3),
          lp(P, p + 'cf', [(-0.2, -0.075), (-0.2, -0.125)], [(3.4, -0.075), (3.4, -0.125)], 0.012, 0.02, 'armor2', 7, 1),
          lp(P, p + 'in', [(1.45, -0.15), (1.45, -0.28)], [(1.7, -0.15), (1.7, -0.28)], 0.006, 0.012, 'rust', 2, 2, bev=0.003)]
    plate_obj(pl, 'forearm_lL', 'forearm', 'forearm', 'arm', 0, (0, -F0 * 0.5, 0), seg)
    return seg


def elbow_cap(w):
    """Elbow cop behind the hinge (rotates with the forearm): domed cap + graphite boss."""
    k = 1.22 if w == 'h' else 1.0
    seg = K.segment(f'ecap_{w}')
    p = f'ec_{w}_'
    prof = [(0.0, -0.1), (0.04, -0.097), (0.07, -0.085), (0.088, -0.06), (0.092, -0.035), (0.078, -0.035), (0.075, -0.055), (0.06, -0.072), (0.035, -0.081), (0.0, -0.084)]
    cap = lathe(p + 'cap', [(r * k, h * k) for r, h in prof], 12, (0, 0, 0), 'z', 'armor', bev=0)
    boss = lathe(p + 'boss', [(0.0, -0.108 * k), (0.022 * k, -0.106 * k), (0.028 * k, -0.096 * k), (0.0, -0.094 * k)], 10, (0, 0, 0), 'z', 'rust', bev=0)
    plate_obj([cap, boss], f'elbowCap_{w}', 'elbowCap', 'forearm', 'arm', 1, (0, 0, -0.08), seg)
    return seg


# ---- legs (biped): pelvis origin = waist (hips at (+-0.2, -0.1, 0)); thigh origin = hip joint;
# shin = knee (T0 below); foot = ankle (S0 below; ground at -AH). Left leg built, right = mirror.
def legs_pelvis():
    seg = K.segment('pelvis')
    p = 'pv_'
    fr = [boxr(p + 'cast', (0.3, 0.13, 0.2), (0, -0.07, 0), 'frame', bev=0.022, seg=1),
          ring(p + 'wr', 0.09, 0.135, -0.03, 0.01, mat='trim', seg=10)]
    for sx in (1, -1):
        x0 = 0.12 if sx > 0 else -0.16
        fr.append(hub(p + 'hh', 0.068, x0, x0 + 0.04, y=-0.1, mat='frame', groove=False))
    frame_obj(fr, 'pelvis_frame', seg)
    P = limbP([(0.06, 0.2, 0.15, 0, 0.0), (-0.04, 0.24, 0.17, 0, 0.01), (-0.14, 0.24, 0.17, 0, 0.02), (-0.26, 0.2, 0.15, 0, 0.03)], 3.0)
    f = [lp(P, p + 'fu', [(-1.4, 0.035), (-1.4, -0.06)], [(1.4, 0.035), (1.4, -0.06)], -0.004, 0.02, 'armor2', 10, 1, ks=0.2),
         lp(P, p + 'ft', [(-0.42, -0.02), (-0.36, -0.25)], [(0.42, -0.02), (0.36, -0.25)], 0.022, 0.026, 'armor', 4, 4, ks=0.2,
            offf=lambda u, v: 0.012 * gauss((u - 0.5) / 0.22)),
         lp(P, p + 'fk', [(-0.07, -0.04), (-0.05, -0.23)], [(0.07, -0.04), (0.05, -0.23)], 0.04, 0.012, 'rust', 1, 3, ks=0.2, bev=0.003)]
    for sx in (1, -1):
        f.append(lp(P, p + 'fs', mx([(0.4, 0.0), (0.44, -0.17)], sx), mx([(1.3, 0.005), (1.25, -0.15)], sx), 0.012, 0.024, 'armor', 3, 2, ks=0.2))
    plate_obj(f, 'pelvisF', 'pelvis.F', 'pelvis', 'legs', 0, (0, -0.08, 0.15), seg)
    b = [lp(P, p + 'bu', [(1.75, 0.035), (1.75, -0.06)], [(4.53, 0.035), (4.53, -0.06)], -0.004, 0.02, 'armor2', 8, 1, ks=0.2),
         lp(P, p + 'bt', [(2.0, 0.0), (2.1, -0.19)], [(4.28, 0.0), (4.18, -0.19)], 0.018, 0.026, 'armor', 7, 3, ks=0.2)]
    plate_obj(b, 'pelvisB', 'pelvis.B', 'pelvis', 'legs', 1, (0, -0.06, -0.15), seg)
    return seg


def leg_thigh():
    seg = K.segment('thigh_L')
    p = 'th_L_'
    fr = [hub(p + 'hub', 0.072, -0.05, 0.065),
          ring(p + 'hr', 0.03, 0.06, -0.12, -0.075, mat='trim'),
          bone(p + 'fem', [(0.04, 0.0), (0.05, 0.14), (0.058, 0.26), (0.05, 0.3)], -T0 + 0.06),
          cylAB(p + 'mus', (0, -0.1, -0.048), (0, -0.33, -0.04), 0.05, 'inner', 6, r2=0.038, bev=0)]
    for sx in (1, -1):
        fr.append(clevis(p + 'clv', -T0, 0.075, sx * 0.081, top=0.14))
    fr.append(boxr(p + 'lug', (0.045, 0.05, 0.05), (0.07, -0.07, 0.035), 'frame', bev=0.006, seg=1))
    fr += ram(p + 'ram', (0.075, -0.08, 0.04), (0.08, -T0 + 0.09, 0.05), 0.019, 'frame', 'rod', seg=6)
    frame_obj(fr, 'th_L_frame', seg)
    # quad volume high and forward, tapering into the knee
    rows = [(0.04, 0.128, 0.128, 0.0, 0.0), (-0.08, 0.142, 0.142, 0.006, 0.01), (-0.2, 0.13, 0.128, 0.006, 0.012), (-0.32, 0.104, 0.104, 0.0, 0.008), (-0.44, 0.088, 0.09, 0.0, 0.005)]
    P = limbP(rows, 2.4)
    a = [lp(P, p + 'sh', [(1.35, -0.06), (1.4, -0.2), (1.32, -0.34)], [(4.95, -0.06), (4.9, -0.2), (4.95, -0.34)], 0.0, 0.026, 'armor', 8, 4, offf=bulge(0.008)),
         lp(P, p + 'in', [(2.9, -0.12), (3.0, -0.3)], [(3.35, -0.12), (3.25, -0.3)], 0.012, 0.014, 'rust', 1, 2, bev=0.003)]
    a += vlame(P, p + 'tl', 0.85, PI / 2, 3.0, 0.06, -0.06, 0.06, 0.016, 0.022, 'armor2', 3)
    plate_obj(a, 'thighL_p', 'thighL', 'thigh', 'legL', 0, (0, -T0 * 0.47, 0.01), seg)
    f = [lp(P, p + 'fr', [(-1.12, -0.1), (-1.15, -0.22), (-1.05, -0.33)], [(0.95, -0.055), (1.0, -0.2), (0.95, -0.33)], 0.008, 0.026, 'armor', 6, 4,
            offf=lambda u, v: 0.014 * gauss((u - 0.52) / 0.16) + 0.008 * math.sin(PI * v))]
    f += vlame(P, p + 'kl', -1.0, 0.0, 1.0, -0.31, -0.365, 0.035, 0.022, 0.022, 'armor2', 3)
    plate_obj(f, 'thighL_F', 'thighL.F', 'thigh', 'legL', 1, (0, -T0 * 0.45, 0.12), seg)
    return seg


def leg_shin():
    seg = K.segment('shin_L')
    p = 'sh_L_'
    fr = [hub(p + 'hub', 0.062, -0.069, 0.069),
          bone(p + 'tib', [(0.034, 0.0), (0.04, 0.12), (0.048, 0.26), (0.044, 0.3)], -S0 + 0.05),
          cylAB(p + 'mus', (0, -0.08, -0.046), (0, -0.28, -0.036), 0.05, 'inner', 6, r2=0.034, bev=0)]
    for sx in (1, -1):
        x0 = 0.092 if sx > 0 else -0.106
        fr.append(hub(p + 'cap', 0.034, x0, x0 + 0.014, mat='trim', seg=8))
        fr.append(clevis(p + 'clv', -S0, 0.055, sx * 0.06, depth=0.02, top=0.12))
    fr += ram(p + 'ram', (0.062, -0.1, -0.05), (0.056, -S0 + 0.08, -0.03), 0.014, 'frame', 'rod', seg=6)
    frame_obj(fr, 'sh_L_frame', seg)
    gl = cylAB(p + 'glow', (0.083, -0.11, 0.045), (0.07, -0.3, 0.035), 0.006, 'glow', 6, bev=0)
    frame_obj([gl], 'sh_L_glow', seg)
    # calf swell high at the back, slim ankle
    rows = [(0.0, 0.098, 0.1, 0, -0.004), (-0.1, 0.112, 0.122, 0, -0.018), (-0.2, 0.105, 0.112, 0, -0.014), (-0.3, 0.08, 0.082, 0, -0.002), (-0.42, 0.064, 0.066, 0, 0.008)]
    P = limbP(rows, 2.4)
    knee = [lathe(p + 'kc', [(0.0, 0.075), (0.03, 0.073), (0.06, 0.06), (0.078, 0.036), (0.082, 0.012), (0.068, 0.012), (0.064, 0.03), (0.05, 0.05), (0.025, 0.058), (0.0, 0.06)], 10, (0, 0.0, 0.032), 'z', 'armor', bev=0),
            lathe(p + 'kw', [(0.05, 0.0), (0.094, 0.0), (0.1, 0.012), (0.094, 0.026), (0.05, 0.026)], 8, (0, -0.005, 0.03), 'z', 'armor2', bev=0)]
    plate_obj(knee, 'kneeL_p', 'kneeL', 'shin', 'legL', 1, (0, 0.0, 0.08), seg)
    c = [lp(P, p + 'cv', [(1.45, -0.07), (1.5, -0.2), (1.4, -0.34)], [(5.0, -0.07), (4.95, -0.2), (5.0, -0.34)], 0.0, 0.024, 'armor', 8, 4, offf=bulge(0.01))]
    plate_obj(c, 'shinL_p', 'shinL', 'shin', 'legL', 0, (0, -S0 * 0.52, -0.03), seg)
    f = [lp(P, p + 'gr', [(-1.3, -0.065), (-1.35, -0.2), (-1.25, -0.35)], [(1.2, -0.065), (1.25, -0.2), (1.18, -0.35)], 0.01, 0.026, 'armor', 6, 4,
            offf=lambda u, v: 0.012 * gauss((u - 0.52) / 0.16)),
         lp(P, p + 'gi', [(-0.22, -0.09), (-0.22, -0.15)], [(0.22, -0.09), (0.22, -0.15)], 0.026, 0.012, 'rust', 2, 1, bev=0.003)]
    f += vlame(P, p + 'al', -1.5, 0.0, 1.5, -0.33, -0.38, 0.035, 0.02, 0.02, 'armor2', 3)
    plate_obj(f, 'shinL_F', 'shinL.F', 'shin', 'legL', 2, (0, -S0 * 0.45, 0.09), seg)
    return seg


def leg_foot():
    seg = K.segment('foot_L')
    p = 'ft_L_'
    fr = [hub(p + 'hub', 0.045, -0.048, 0.048, groove=False),
          boxr(p + 'blk', (0.07, 0.05, 0.07), (0, -0.035, 0.0), 'frame', bev=0.008, seg=1),
          prism(p + 'sole', [(-0.12, -AH), (0.2, -AH), (0.23, -AH + 0.015), (0.2, -AH + 0.035), (0.05, -AH + 0.045), (-0.1, -AH + 0.045), (-0.13, -AH + 0.025)], 0.16, 'zy', (0, 0, 0), 'frame', bev=0.006, seg=1),
          prism(p + 'toe', [(0.17, -AH), (0.28, -AH), (0.29, -AH + 0.014), (0.18, -AH + 0.045)], 0.15, 'zy', (0, 0, 0), 'inner', bev=0.005, seg=1),
          cylAB(p + 'pin', (-0.075, -AH + 0.03, 0.175), (0.075, -AH + 0.03, 0.175), 0.016, 'trim', 8, bev=0),
          prism(p + 'heel', [(-0.11, -AH), (-0.17, -AH), (-0.165, -AH + 0.03), (-0.11, -AH + 0.045)], 0.09, 'zy', (0, 0, 0), 'frame', bev=0.005, seg=1)]
    frame_obj(fr, 'ft_L_frame', seg)
    P = sellP((0, -0.045, 0.07), (0.085, 0.058, 0.17), 0.8)
    a = [patch(p + 'in', P, [(0.24, -1.6), (0.24, 1.6)], [(1.55, -1.7), (1.55, 1.7)], 0.0, 0.022, 'armor', 5, 6, ks=0.12, kt=0.08),
         patch(p + 'tc', P, [(0.1, -1.5), (0.1, 1.5)], [(0.42, -1.55), (0.42, 1.55)], 0.012, 0.02, 'armor2', 1, 5, ks=0.12, kt=0.08),
         patch(p + 'ri', P, [(0.5, -0.12), (0.5, 0.12)], [(1.4, -0.12), (1.4, 0.12)], 0.006, 0.012, 'rust', 2, 1, ks=0.12, kt=0.08, bev=0.003),
         prism(p + 'hg', [(-0.03, -0.05), (-0.13, -0.055), (-0.12, -0.005), (-0.06, 0.02)], 0.12, 'zy', (0, 0, 0), 'armor2', bev=0.006, seg=1)]
    plate_obj(a, 'footL_p', 'footL', 'foot', 'legL', 0, (0, -0.04, 0.05), seg)
    return seg


# ================================================================== build + layout for preview / AO
import re
segs = {k: build_torso(k) for k in ('light', 'std', 'heavy')}
heads = {'sentinel': head_sentinel(), 'warden': head_warden(), 'heavy': head_heavy()}
limbs = {}
for w in ('n', 'h'):
    limbs['armU_' + w] = arm_upper(w)
    limbs['armF_' + w] = arm_fore(w)
    limbs['faFull_' + w] = arm_fore_full(w)
    limbs['ecap_' + w] = elbow_cap(w)
limbs['faLight'] = arm_fore_light()
limbs['pelvis'] = legs_pelvis()
limbs['thigh'] = leg_thigh()
limbs['shin'] = leg_shin()
limbs['foot'] = leg_foot()

# right-hand copies (mirrored meshes, R tag ids / regions)
RN = lambda s: re.sub(r'L(?=$|[._])', 'R', s)
mirrors = {}
for key, seg in list(limbs.items()):
    if seg.name.endswith('_L'):
        mirrors[key] = mirror_seg(seg, seg.name[:-2] + '_R', RN)

# material folding: one material per plate / frame (draw calls); glow / eye / core stay separate
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH' or o.get('pd_cutter'):
        continue
    names = [m.name.split('.')[0] for m in o.data.materials if m]
    if o.get('pd_tag'):
        fold(o, 'armor', FOLD_PLATE)
    elif o.name.startswith('frame_'):
        for i, m in enumerate(o.data.materials):
            if m and m.name.split('.')[0] == 'rod':
                o.data.materials[i] = K.mat('trim')
        fold(o, 'frame', FOLD_FRAME_TRIM, extra=['trim'])
    elif any(n in ('frame', 'inner', 'trim', 'rod', 'rubber') for n in names):
        fold(o, 'frame', FOLD_FRAME)

# layout (AO only; glb.ts ignores the segment transform): three assembled robots in rest pose
X = {'light': -1.9, 'std': 0.0, 'heavy': 2.0}
for k, s in segs.items():
    s.location = G(X[k], 0, 0)
for (hk, tk) in (('sentinel', 'light'), ('warden', 'std'), ('heavy', 'heavy')):
    heads[hk].location = G(X[tk], HEAD[1], 0)
SHX, SHY = SH[0], SH[1]


def put(seg, x, y, z=0.0):
    seg.location = G(x, y, z)


for w, x0 in (('n', 0.0), ('h', 2.0)):
    for sx, d in ((1, limbs), (-1, mirrors)):
        put(d['armU_' + w], x0 + sx * SHX, SHY)
        put(d['armF_' + w], x0 + sx * SHX, SHY - U0)
        put(d['faFull_' + w], x0 + sx * SHX, SHY - U0)
    put(limbs['ecap_' + w], x0 + SHX, SHY - U0)
for sx, d in ((1, limbs), (-1, mirrors)):
    put(d['faLight'], -1.9 + sx * SHX, SHY - U0)
    put(d['thigh'], sx * 0.2, -0.1)
    put(d['shin'], sx * 0.2, -0.1 - T0)
    put(d['foot'], sx * 0.2, -0.1 - T0 - S0)
put(limbs['pelvis'], 0, 0)

preview = '--no-preview' not in sys.argv
LIMB_SEGS = set(s.name for s in list(limbs.values()) + list(mirrors.values()))
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and not o.get('pd_cutter'):
        # limb shells use fewer sections around the bone: smooth across wider facet angles
        autosharp(o, 42 if (o.parent and o.parent.name in LIMB_SEGS) else 28)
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
        apply_tint(o)
K.finish('upper_guard', ao=False, preview=False)


def mesh_desc(root):
    return [o for o in root.children_recursive if o.type == 'MESH']


def robot(tk, hk, w):
    objs = mesh_desc(segs[tk]) + mesh_desc(heads[hk])
    if tk != 'light':
        for key in ('armU_', 'armF_', 'faFull_'):
            objs += mesh_desc(limbs[key + w]) + mesh_desc(mirrors[key + w])
        objs += mesh_desc(limbs['ecap_' + w])
    if tk == 'std':
        for key in ('thigh', 'shin', 'foot'):
            objs += mesh_desc(limbs[key]) + mesh_desc(mirrors[key])
        objs += mesh_desc(limbs['pelvis'])
    return objs


if preview:
    K.render_preview('upper_guard')
    V = {'front': (0, 0.08, 1), 'q34': (0.75, 0.3, 0.65), 'side': (1, 0.05, 0), 'back': (-0.3, 0.15, -1), 'game45': (0.45, 1.25, 0.9)}
    objs = robot('std', 'warden', 'n')
    closeup('ug', objs, V, 'std')
    bare = [o for o in objs if not o.get('pd_tag')]
    closeup('ug', bare, {'front': V['front'], 'q34': V['q34']}, 'std_bare')
    arm = mesh_desc(limbs['armU_n']) + mesh_desc(limbs['armF_n']) + mesh_desc(limbs['faFull_n']) + mesh_desc(limbs['ecap_n'])
    closeup('ug', arm, {'outer': (1, 0.1, 0.25), 'front': (0.2, 0.1, 1), 'back': (0.3, 0.1, -1)}, 'arm', 700)
    leg = sum((mesh_desc(limbs[k]) for k in ('thigh', 'shin', 'foot')), [])
    closeup('ug', leg, {'outer': (1, 0.1, 0.3), 'front': (0.2, 0.1, 1), 'back': (0.3, 0.1, -1)}, 'leg', 700)
    if '--all' in sys.argv:
        for tk, hk in (('light', 'sentinel'), ('heavy', 'heavy')):
            closeup('ug', robot(tk, hk, 'h'), V, tk)
    for hk in heads:
        closeup('ug', mesh_desc(heads[hk]), {'front': (0, 0.1, 1), 'q34': (0.8, 0.25, 0.6), 'side': (1, 0.05, 0)}, 'head_' + hk, 600)

