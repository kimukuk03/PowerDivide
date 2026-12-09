"""
POWER DIVIDE Phase 10A - final boss "Sovereign" hybrid exterior (Agent S; stage 1: torso + head,
stage 2: stylised porcelain face (glowing irises, sculpted lips), sheathed neck, arm / leg exteriors).

Segments (see src/robot/hybrid/models/sovereign.ts):
  torso  origin = waist joint (rig `spine`), +Z front, +X her left. Shoulder sockets (+-0.30, 0.70, -0.01),
         neck joint (0, 0.90, 0) = SOV_LAYOUT (sov_anim.ts).
  head   origin = neck joint, face +Z. pd_node 'eyes' (rig.expr smile squints it about its origin).
Plates (ids / zones = the Phase 9 procedural sovereign):
  chest.L / chest.R (chest 0), collar (chestOuter 1), flank.L / flank.R (chestOuter 0), back (back 0),
  shoulder.L (shoulder 0) / shoulder.R (shoulder 1), abdomen (pelvis 1), waist (pelvis 0),
  face (head 0), head.shell (headOuter 1: ear receptors + nape guard), head.crown (headOuter 0: sculpted updo + chignon + circlet).
  Stage 2 segments (names without dots: three's GLTFLoader strips them): armU_<s> / armF_<s> (upperArm, deltoid /
  forearm, elbowCap + mesh nodes vane.1 / vane.-1), pelvis (pelvis.F, hip.L / hip.R, pelvis.B), thigh_<s> (thigh<s>,
  thigh<s>.X), shin_<s> (shin<s>, knee<s>), foot_<s> (foot<s>); hooked by sov_arm.ts / sov_legs.ts dressers.
  Budget: pdkit_sov.RES scales panel / blob resolution (whole boss in game ~44k tris incl. hands and coat).
Run: node blender/build.mjs sovereign
"""
import sys, os, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import bpy, bmesh
from mathutils import Vector
import pdkit as K
from pdkit import G
from pdkit_sov import (PI, lerp, clamp, g, sstep, ctab, grid, finish_panel, panel, const, strip, revolve, render_views, blob, blob_rim, join_all, stats, smooth_all, limb, ring, lens_hub, mark_soft, smooth_all2, smooth_ao)

K.reset()
import pdkit_sov
pdkit_sov.RES = 0.66
# preview colours close to the in-game sovereign finish (SOV_MATS); the game uses its own palette
for k, c in {'armor': (0.93, 0.925, 0.91), 'armor2': (0.82, 0.84, 0.87), 'frame': (0.68, 0.71, 0.75), 'trim': (0.86, 0.88, 0.9),
             'inner': (0.12, 0.125, 0.14), 'rod': (0.9, 0.92, 0.94), 'gold': (0.88, 0.7, 0.38), 'glow': (1.0, 0.82, 0.5),
             'energy': (1.0, 0.9, 0.65), 'eye': (1.0, 0.86, 0.55)}.items():
    K.mat(k, c)

def make_plate(name, parts, pid, zone, region, order, pivot):
    o = join_all(parts, name)
    K.set_origin(o, pivot)
    K.plate(o, pid, zone, region, order)
    return o

def mirror_pts(pts, sx):
    return [(p * sx, q) for p, q in pts] if sx > 0 else [(-p, q) for p, q in reversed(pts)]

# ============================================================== TORSO
TORSO = K.segment('torso')
SHX, SHY, SHZ = 0.30, 0.70, -0.01

# half-width / half-depth profiles (origin = waist); the bottom meets the legs' pelvis top (r 0.112, zs 0.74)
TX = [(0.0, 0.104), (0.08, 0.088), (0.16, 0.085), (0.25, 0.095), (0.34, 0.113), (0.43, 0.14), (0.52, 0.16), (0.6, 0.175), (0.67, 0.186), (0.72, 0.187), (0.77, 0.172), (0.81, 0.136), (0.85, 0.075)]
TZ = [(0.0, 0.078), (0.08, 0.066), (0.16, 0.063), (0.25, 0.068), (0.34, 0.081), (0.43, 0.093), (0.52, 0.103), (0.6, 0.108), (0.67, 0.108), (0.72, 0.103), (0.77, 0.094), (0.81, 0.08), (0.85, 0.056)]
BUST_Y = 0.59

def bust(phi, y):
    a = abs(phi)
    sy = 0.05 if y < BUST_Y else 0.11
    return 0.044 * g(a - 0.5, 0.32) * g(y - BUST_Y, sy)

def S(phi, y, dr=0.0):
    """Torso surface: phi 0 = front, +pi/2 = her left (+X)."""
    rx = ctab(TX, y) + dr
    rz = ctab(TZ, y) + dr
    s, c = math.sin(phi), math.cos(phi)
    x = rx * s
    z = rz * c
    if c < 0:
        z *= 1 - 0.1 * sstep(0.25, 0.65, y) * (-c)          # flatter back
    b = bust(phi, y) * max(0.0, c) ** 0.6
    z += b
    x += b * 0.35 * s
    z += 0.012 * sstep(0.35, 0.7, y) * max(0.0, c)       # upper chest carried forward
    return (x, y, z)

frame_parts = []
def F(o):
    frame_parts.append(o)
    return o

# ---- silver inner body (ribbed: shallow horizontal ribs read as a mechanical ribcage between the plates)
def inner_surf(s, t):
    phi = lerp(-PI, PI, s); y = lerp(0.0, 0.84, t)
    rib = 0.003 * (0.5 + 0.5 * math.cos(y * 2 * PI / 0.034)) * sstep(0.18, 0.3, y) * (1 - sstep(0.48, 0.55, y))
    return S(phi, y, -0.015 + rib)
F(grid('t_inner', inner_surf, 22, 16, 'frame', TORSO))

# ---- integrated core: deep sternum well with a vertical lens, visible through the seam between the bust plates
cz = lambda y: S(0, y, -0.012)[2]
F(revolve('t_coreRing', [(0.022, -0.012), (0.03, -0.004), (0.031, 0.004), (0.024, 0.008)], (0, 0.585, cz(0.585) - 0.006), axis='z', seg=16, material='frame', parent=TORSO))
F(K.sphere('t_core', 1.0, at=(0, 0.585, cz(0.585) - 0.002), material='energy', parent=TORSO, seg=10, rings=6, scale=(0.016, 0.05, 0.01)))
F(strip('t_stern', lambda t: S(0, lerp(0.44, 0.72, t), -0.008), 12, lambda t: 0.005, 0.004, lambda t: (0, 0, 1), 'glow', TORSO))

# ---- conduits: under-bust light lines, corset rings
UB = [(0.04, 0.475), (0.3, 0.447), (0.6, 0.443), (0.9, 0.465), (1.1, 0.51)]
for sx in (1, -1):
    F(strip('t_ub%d' % sx, lambda t, sx=sx: S(sx * ctab([(i / 4, p) for i, (p, _) in enumerate(UB)], t), ctab([(i / 4, q) for i, (_, q) in enumerate(UB)], t) - 0.012, -0.006), 10,
            lambda t: 0.003, 0.004, lambda t, sx=sx: (math.sin(sx * lerp(0.06, 1.1, t)), 0, math.cos(lerp(0.06, 1.1, t))), 'glow', TORSO))
LAMES = [(0.315, 0.392), (0.222, 0.298), (0.13, 0.205)]
LAME_W = [1.38, 1.26, 1.2]
chev = lambda phi: -0.045 * g(phi, 0.7)
for i, (y0, y1) in enumerate(LAMES):
    F(grid('t_ring%d' % i, lambda s, t, y0=y0, i=i: S(lerp(-LAME_W[i], LAME_W[i], s), y0 - 0.004 + chev(lerp(-LAME_W[i], LAME_W[i], s)) + 0.004 * t, -0.008), 24, 1, 'glow', TORSO))

# ---- spine: machined vertebrae in the back channel + light line
y = 0.1
while y < 0.8:
    p = S(PI, y, -0.008)
    v = K.box('t_vert', (0.03, 0.02, 0.016), at=(0, y, p[2] - 0.001), material='frame', parent=TORSO)
    pass
    F(v)
    y += 0.07
F(strip('t_spineGlow', lambda t: S(PI, lerp(0.1, 0.78, t), -0.013), 12, lambda t: 0.0028, 0.004, lambda t: (0, 0, -1), 'glow', TORSO))

# ---- neck: slender column with silver tendons and a graphite throat sleeve
F(revolve('t_neck', [(0.056, 0.0), (0.045, 0.04), (0.035, 0.09), (0.031, 0.13), (0.03, 0.165)], (0, 0.765, -0.012), seg=18, material='frame', parent=TORSO))
for sx in ():
    F(strip('t_cord%d' % sx, lambda t, sx=sx: (sx * lerp(0.03, 0.017, t), lerp(0.79, 0.93, t), lerp(0.04, 0.0, t)), 10, lambda t: 0.005 * (1 - 0.3 * t), 0.006,
            lambda t, sx=sx: (sx * 0.6, 0, 1), 'frame', TORSO))

# ---- shoulder joints: layered gimbal housings + clavicle struts
for sx in (1, -1):
    F(revolve('t_shHouse%d' % sx, [(r, h * sx) for r, h in [(0.026, -0.04), (0.052, -0.034), (0.058, -0.016), (0.056, 0.004), (0.046, 0.012), (0.038, 0.02)]], (sx * 0.245, SHY, SHZ), axis='x', seg=14, material='frame', parent=TORSO))
    F(revolve('t_shGold%d' % sx, [(r, h * sx) for r, h in [(0.059, -0.003), (0.062, 0.0), (0.059, 0.003)]], (sx * 0.236, SHY, SHZ), axis='x', seg=18, material='gold', parent=TORSO))
    F(revolve('t_shInner%d' % sx, [(r, h * sx) for r, h in [(0.04, -0.02), (0.043, 0.0), (0.039, 0.02)]], (sx * 0.275, SHY, SHZ), axis='x', seg=12, material='frame', parent=TORSO))
    F(strip('t_clav%d' % sx, lambda t, sx=sx: (sx * lerp(0.04, 0.23, t), lerp(0.79, SHY + 0.03, t) + 0.01 * math.sin(PI * t), lerp(0.055, 0.0, t)), 6,
            lambda t: 0.008, 0.011, lambda t: (0, 1, 0.2), 'frame', TORSO))

# ---- waist bearing (meets the legs' pelvis)
wb = revolve('t_waistBrg', [(0.097, -0.02), (0.103, -0.006), (0.101, 0.018), (0.093, 0.036)], (0, 0.02, 0.0), seg=24, material='frame', parent=TORSO)
wb.scale = (1, 0.74, 1)
F(wb)
join_all(frame_parts, 't_frame')

# ============================================================== TORSO PLATES
# ---- bust plates: shield-shaped sculpted cups with a rolled rim, sternum seam between them (core shows through)
CUP = [(0.05, 0.71), (0.3, 0.726), (0.62, 0.728), (0.95, 0.708), (1.13, 0.65), (1.14, 0.57), (1.02, 0.49), (0.8, 0.45), (0.52, 0.437), (0.26, 0.45), (0.08, 0.49), (0.04, 0.61)]
for sx in (1, -1):
    sd = 'L' if sx > 0 else 'R'
    P = []
    P.append(blob('cup' + sd, S, (sx * 0.56, 0.59), mirror_pts(CUP, sx), 22, 0.006, 0.014, 'armor', TORSO,
                  warp=lambda rho, u: 0.004 * (1 - rho * rho) - 0.004 * sstep(0.82, 1.0, rho)))
    # pearl clavicle lame layered over the top of the cup (V toward the sternum) + gold piping on its lower edge
    lo = lambda phi: 0.71 + 0.03 * (abs(phi) / 1.12) ** 1.4 - 0.022 * g(phi, 0.22)
    P.append(panel('clav' + sd, S, (lambda t, sx=sx: 0.04 if sx > 0 else -1.12), (lambda t, sx=sx: 1.12 if sx > 0 else -0.04),
                   lo, lambda phi: 0.766 + 0.03 * (abs(phi) / 1.12) ** 1.4, 18, 4, 0.019, 0.01, 'armor2', TORSO,
                   warp=lambda phi, y, s, t: -0.004 * t * t))
    P.append(panel('clavG' + sd, S, (lambda t, sx=sx: 0.05 if sx > 0 else -1.11), (lambda t, sx=sx: 1.11 if sx > 0 else -0.05),
                   lambda phi: lo(phi) - 0.004, lambda phi: lo(phi) + 0.003, 18, 1, 0.0215, 0.004, 'gold', TORSO, bev=0))
    make_plate('chest.' + sd, P, 'chest.' + sd, 'chest', 'torso', 0, (sx * 0.09, 0.58, 0.1))

# ---- collar: V gorget (pearl, gold edge) + low standing collar flaring behind the neck
def NK(phi, y, dr=0.0):
    r = ctab(TX, y) + 0.022 - (y - 0.75) * 0.62 + dr
    rz = ctab(TZ, y) + 0.022 - (y - 0.75) * 0.45 + dr
    return (math.sin(phi) * r, y, math.cos(phi) * rz + 0.014 * max(0, math.cos(phi)))
P = []
y0 = lambda phi: 0.762 + 0.04 * (abs(phi) / 1.5) ** 1.2 - 0.032 * g(phi, 0.26)
y1 = lambda phi: 0.79 + 0.05 * (abs(phi) / 1.5) ** 1.1 - 0.014 * g(phi, 0.4)
P.append(panel('gorget', NK, const(-1.45), const(1.45), y0, y1, 34, 4, 0.0, 0.01, 'armor2', TORSO))
P.append(panel('gorgetG', NK, const(-1.43), const(1.43), lambda phi: y0(phi) - 0.004, lambda phi: y0(phi) + 0.002, 34, 1, 0.003, 0.004, 'gold', TORSO, bev=0))
cr = lambda y: 0.07 + (y - 0.8) * 0.75
def CO(phi, y, dr=0.0):
    return (math.sin(phi) * (cr(y) + dr), y, math.cos(phi) * (cr(y) + dr) * 0.92 - 0.02)
ctop = lambda phi: 0.852 + 0.018 * g(phi - PI, 0.8)
P.append(panel('collarBack', CO, const(1.45), const(2 * PI - 1.45), const(0.8), ctop, 26, 5, 0.0, 0.009, 'armor', TORSO))
P.append(panel('collarG', CO, const(1.45), const(2 * PI - 1.45), lambda phi: ctop(phi) - 0.006, ctop, 26, 1, 0.0015, 0.004, 'gold', TORSO, bev=0))
jz = S(0, 0.735, 0.022)[2]
P.append(K.sphere('jewelG', 1.0, at=(0, 0.737, jz + 0.002), material='gold', parent=TORSO, seg=14, rings=8, scale=(0.012, 0.018, 0.006)))
P.append(K.sphere('jewelE', 1.0, at=(0, 0.737, jz + 0.006), material='gold', parent=TORSO, seg=8, rings=5, scale=(0.007, 0.011, 0.004)))
# neck sheath: three shingled pearl lames stacked up the slender column (front dips with the throat), gold top edge
NZ = -0.012
def NL(phi, y, dr=0.0):
    r = 0.052 - (y - 0.79) * 0.16 + dr
    return (math.sin(phi) * r, y, math.cos(phi) * r * 1.04 + NZ)
for i in range(3):
    yb = 0.8 + i * 0.027
    lo = lambda phi, yb=yb: yb - 0.012 * max(0.0, math.cos(phi)) ** 2
    hi = lambda phi, yb=yb: yb + 0.03 - 0.008 * max(0.0, math.cos(phi)) ** 2
    P.append(panel('neckL%d' % i, NL, const(-PI), const(PI), lo, hi, 22, 3, 0.002, 0.0035, 'armor2', TORSO, warp=lambda phi, y, s, t: 0.005 * (1 - t) ** 2))
P.append(panel('neckG', NL, const(-PI), const(PI), lambda phi: hi(phi) - 0.0035, hi, 28, 1, 0.0026, 0.002, 'gold', TORSO, bev=0))
make_plate('collar', P, 'collar', 'chestOuter', 'torso', 1, (0, 0.8, 0.0))

# ---- flanks: two slanted rib plates per side (follow the ribs: back-high to front-low)
RIB_A = [(1.1, 0.47), (1.3, 0.44), (1.52, 0.52), (1.66, 0.63), (1.62, 0.69), (1.42, 0.69), (1.2, 0.62), (1.14, 0.56)]
RIB_B = [(1.6, 0.45), (1.8, 0.44), (2.02, 0.53), (2.1, 0.64), (2.04, 0.7), (1.86, 0.7), (1.7, 0.6), (1.64, 0.52)]
for sx in (1, -1):
    sd = 'L' if sx > 0 else 'R'
    P = [blob('ribA' + sd, S, (sx * 1.38, 0.57), mirror_pts(RIB_A, sx), 14, 0.008, 0.012, 'armor', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho)),
         blob('ribB' + sd, S, (sx * 1.86, 0.575), mirror_pts(RIB_B, sx), 14, 0.005, 0.012, 'armor', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho))]
    make_plate('flank.' + sd, P, 'flank.' + sd, 'chestOuter', 'torso', 0, (sx * 0.17, 0.55, -0.01))

# ---- back: wing-shaped shoulder-blade plates, spine channel open between them
WING = [(2.25, 0.79), (2.6, 0.8), (3.03, 0.77), (3.06, 0.62), (2.98, 0.47), (2.75, 0.43), (2.45, 0.47), (2.2, 0.6)]
P = []
for sx in (1, -1):
    P.append(blob('wing%d' % sx, S, (sx * 2.65, 0.62), mirror_pts(WING, sx), 14, 0.006, 0.013, 'armor', TORSO, warp=lambda rho, u: 0.004 * (1 - rho * rho)))
    P.append(blob('wingS%d' % sx, S, (sx * 2.62, 0.66), mirror_pts([(2.35, 0.74), (2.75, 0.75), (2.95, 0.68), (2.85, 0.58), (2.55, 0.57), (2.37, 0.64)], sx), 12, 0.019, 0.009, 'armor', TORSO))
make_plate('back', P, 'back', 'back', 'back', 0, (0, 0.6, -0.12))

# ---- pauldrons: teardrop shells over the gimbal joint flowing into the trapezius yoke, cascading lames
def PS_for(sx, R=(0.094, 0.082, 0.106), tilt=0.7, C=None):
    C = Vector(C or (sx * 0.266, SHY + 0.004, SHZ))
    n = Vector((sx * math.sin(tilt), math.cos(tilt), 0.0)).normalized()
    f = Vector((0, 0, 1))
    l = n.cross(f).normalized() * sx  # toward the arm (outward-down)
    def PS(p, q, dr=0.0):
        rho = math.hypot(p, q)
        if rho < 1e-9: d = n.copy()
        else: d = n * math.cos(rho) + (f * (p / rho) + l * (q / rho)) * math.sin(rho)
        # ellipsoid radii in world axes (x lateral, y up, z depth)
        return (C.x + d.x * (R[0] + dr), C.y + d.y * (R[1] + dr), C.z + d.z * (R[2] + dr))
    return PS

CAP = [(1.1, 0.25), (0.88, 0.88), (0.0, 1.15), (-0.88, 0.88), (-1.1, 0.25), (-0.88, -0.55), (-0.4, -1.12), (0.4, -1.12), (0.88, -0.55)]
L2 = [(0.98, 0.9), (0.5, 1.32), (0.0, 1.42), (-0.5, 1.32), (-0.98, 0.9), (-0.45, 1.06), (0.0, 1.1), (0.45, 1.06)]
for sx in (1, -1):
    sd = 'L' if sx > 0 else 'R'
    PS = PS_for(sx)
    cen = lambda p, sx=sx: (sx * 0.282, SHY - 0.01, SHZ)
    P = [blob('cap' + sd, PS, (0.0, 0.0), CAP, 18, 0.0, 0.013, 'armor', TORSO, center=cen,
              warp=lambda rho, u: 0.006 * (1 - rho * rho) - 0.003 * sstep(0.85, 1, rho))]
    # gold rim along the arm-side edge of the cap (follows the outline exactly)
    P.append(blob_rim('capG' + sd, PS, (0.0, 0.0), CAP, 0.0, 4 / 9, 0.95, 1.0, 26, 0.0035, 0.004, 'gold', TORSO, center=cen))
    # second lame: a crescent tucked under the cap edge over the deltoid
    PS2 = PS_for(sx, (0.099, 0.087, 0.11))
    def lame_fn(s_, t_, PS2=PS2):
        p = lerp(-0.92, 0.92, s_)
        k = (1 - (p / 0.98) ** 2) ** 0.5
        q = lerp(0.72 + 0.3 * k, 1.0 + 0.42 * k, t_)
        return PS2(p, q, 0.0)
    lo2 = grid('lame' + sd, lame_fn, 24, 4, 'armor2', TORSO, center=cen)
    finish_panel(lo2, 0.011, 0.0028)
    P.append(lo2)
    # trapezius yoke: smooth sloped panel from the collar to the cap (covers the clavicle strut)
    def YK(u, v, dr=0.0, sx=sx):
        x = sx * lerp(0.075, 0.255, u)
        yy = 0.805 - 0.055 * u * u + 0.012 * math.sin(PI * u) - 0.05 * v * v + dr
        z = SHZ - 0.004 + v * lerp(0.07, 0.088, u)
        return (x, yy, z)
    YKO = [(0.0, -0.55), (0.45, -0.85), (0.95, -0.8), (1.0, 0.0), (0.95, 0.8), (0.45, 0.85), (0.0, 0.55), (-0.04, 0.0)]
    P.append(blob('yoke' + sd, YK, (0.5, 0.0), YKO, 11, 0.0, 0.011, 'armor2', TORSO, out=(0, 1, 0), warp=lambda rho, u: 0.004 * (1 - rho * rho)))
    make_plate('shoulder.' + sd, P, 'shoulder.' + sd, 'shoulder', 'torso', 0 if sx > 0 else 1, (sx * SHX * 1.06, SHY + 0.05, SHZ))

# ---- corset waist: shingled lames tapering toward the waist (pelvis zone); light rings between them
def lame(name, i, mat):
    y0, y1 = LAMES[i]
    w = LAME_W[i]
    return panel(name, S, const(-w), const(w), lambda phi: y0 + chev(phi), lambda phi: y1 + chev(phi), 32, 4, 0.006, 0.011, mat, TORSO,
                 warp=lambda phi, y, s, t: 0.006 * sstep(0.3, 1.0, t) - 0.003 * sstep(0.8, 1.0, abs(s * 2 - 1)))
make_plate('abdomen', [lame('lame0', 0, 'armor'), lame('lame1', 1, 'armor')], 'abdomen', 'pelvis', 'torso', 1, (0, 0.33, 0.08))
P = [lame('lame2', 2, 'armor')]
LB = [(2.3, 0.07), (2.7, 0.06), (3.08, 0.08), (3.08, 0.37), (2.75, 0.39), (2.35, 0.35), (2.15, 0.21)]
for sx in (1, -1):
    P.append(blob('lowBack%d' % sx, S, (sx * 2.7, 0.22), mirror_pts(LB, sx), 14, 0.004, 0.012, 'armor', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho)))
P.append(panel('belt', S, const(-1.18), const(1.18), lambda phi: LAMES[2][0] + chev(phi) + 0.005, lambda phi: LAMES[2][0] + chev(phi) + 0.011, 40, 1, 0.0175, 0.004, 'gold', TORSO, bev=0))
make_plate('waist', P, 'waist', 'pelvis', 'torso', 0, (0, 0.15, 0.04))

# ============================================================== HEAD (stage 2: stylised porcelain mask)
HEAD = K.segment('head')
HC = Vector((0.0, 0.148, 0.006))
HR = Vector((0.083, 0.123, 0.1))
# jaw width (fraction of the cranium width) against the depth below the eye line: a soft jaw angle
# under the ears, a narrow rounded chin
JAW = [(0.0, 1.0), (0.25, 0.985), (0.45, 0.94), (0.6, 0.86), (0.74, 0.72), (0.86, 0.54), (1.0, 0.36)]

def feat(xs, ys):
    """Facial relief (unit-sphere coords before reshaping, front +z). Every feature is >= ~1.5 grid
    steps wide (no aliasing streaks); crisp lines (lips, lids, lashes, seams) are real geometry."""
    ax = abs(xs)
    dz = 0.0
    dz -= 0.066 * g(ax - 0.36, 0.17) * g(ys - 0.07, 0.11)       # eye sockets
    dz += 0.022 * g(ax - 0.37, 0.14) * g(ys - 0.15, 0.06)       # upper lid fullness
    dz += 0.04 * g(ax - 0.3, 0.22) * g(ys - 0.27, 0.08)         # brow
    k = clamp((0.12 - ys) / 0.42)
    dz += (0.03 + 0.12 * k ** 1.4) * g(xs, 0.062 + 0.035 * k) * sstep(-0.41, -0.3, ys) * (1 - sstep(0.08, 0.2, ys))  # nose
    dz += 0.028 * g(xs, 0.075) * g(ys + 0.31, 0.06)              # nose tip
    dz += 0.016 * g(ax - 0.11, 0.06) * g(ys + 0.34, 0.05)        # alar wings
    dz += 0.05 * g(ax - 0.55, 0.15) * g(ys + 0.05, 0.11)         # cheekbones
    dz -= 0.013 * g(ax - 0.5, 0.16) * g(ys + 0.37, 0.14)         # cheek hollow (soft)
    dz += 0.05 * g(xs, 0.26) * g(ys + 0.58, 0.12)                # mouth mound (lips sit on it)
    dz -= 0.022 * g(xs, 0.2) * g(ys + 0.735, 0.05)               # mentolabial crease
    dz += 0.065 * g(xs, 0.17) * g(ys + 0.87, 0.08)               # chin
    dz -= 0.02 * g(ax - 0.85, 0.2) * g(ys - 0.2, 0.25)           # temples
    return dz

def headP(a, e, dr=0.0):
    """Head surface at azimuth a (0 = front, + = her left) / elevation e, offset dr (m) outward."""
    ce = math.cos(e)
    xs, ys, zs = math.sin(a) * ce, math.sin(e), math.cos(a) * ce
    x, y, z = xs, ys, zs
    if ys < 0:
        x *= ctab(JAW, -ys)
        y *= 0.91
        z *= 1 - 0.07 * ys * ys
    x *= 1 + 0.05 * g(abs(xs) - 0.6, 0.2) * g(ys + 0.05, 0.14)   # cheekbone width
    if ys > 0.3:
        y = 0.3 + (y - 0.3) * 0.8                                  # lower, rounder cranium
        z -= 0.035 * (1 - z) * sstep(0.3, 0.9, ys)
    if z < 0:
        z *= 0.88                                                  # shallower back of the skull
    if z > 0:
        z = z ** 0.8                                               # flatter-fronted face (not a ball)
    z += feat(xs, ys) * sstep(0.1, 0.65, zs)
    return tuple(HC + Vector((x * (HR.x + dr), y * (HR.y + dr), z * (HR.z + dr))))

def faceAt(xs, ys, dr=0.0):
    """Head surface at the unit-sphere front coordinates (xs, ys) (feature placement)."""
    e = math.asin(clamp(ys, -0.999, 0.999))
    a = math.asin(clamp(xs / max(1e-6, math.cos(e)), -0.999, 0.999))
    return headP(a, e, dr)

cenH = lambda p: tuple(HC)
hframe = []
def HF(o):
    hframe.append(o)
    return o

HF(grid('h_skull', lambda s, t: headP(lerp(-PI, PI, s), lerp(-1.35, 1.45, t), -0.006), 20, 12, 'frame', HEAD, center=cenH))
# throat: slender sheathed column (silver core, pearl front sheath), the top of the torso's lame stack
HF(revolve('h_neck', [(0.027, -0.045), (0.028, 0.0), (0.03, 0.04), (0.028, 0.075)], (0, 0.0, -0.012), seg=16, material='frame', parent=HEAD))
SHE = lambda phi, y, dr=0.0: (math.sin(phi) * (0.0315 + dr + 0.003 * (y + 0.04) / 0.1), y, math.cos(phi) * (0.0315 + dr + 0.005 * (y + 0.04) / 0.1) - 0.012)
HF(panel('h_sheath', SHE, const(-PI), const(PI), const(-0.03), lambda phi: 0.05 - 0.02 * (abs(phi) / PI) ** 1.5, 20, 5, 0.0, 0.004, 'armor', HEAD,
          warp=lambda phi, y, s, t: 0.0025 * g(phi, 0.5)))
# side mechanics in the gap between the mask and the hair shell
for sx in (1, -1):
    HF(grid('h_side%d' % sx, lambda s, t, sx=sx: headP(sx * lerp(1.0, 1.6, s), lerp(-0.9, 0.3, t), -0.002), 6, 8, 'frame', HEAD, center=cenH))
join_all(hframe, 'h_frame')

# ---- eyes: almond glowing lenses under porcelain lids with a winged lash line (one mesh under the
# named node so cutscenes can squint them: rig.expr.smile scales the node)
EYE_X, EYE_Y, EW, EH = 0.36, 0.07, 0.165, 0.064
eye_c = faceAt(EYE_X, EYE_Y)
EYES = K.node('eyes', (0, eye_c[1], 0), HEAD)
bpy.context.view_layer.update()
def almond(s, t, sx, w, h, dr):
    """s -1 inner corner .. +1 outer corner, t -1 lower lid .. +1 upper lid."""
    lift = 0.032 * ((s + 1) / 2) ** 2 - 0.006 * (1 - s) / 2
    hh = h * max(0.0, 1 - s * s) ** 0.62 * (1.0 if t > 0 else 0.72)
    return faceAt(sx * (EYE_X + s * w), EYE_Y + lift + t * hh, dr)
eparts = []
for sx in (1, -1):
    def eye_part(name, t0, t1, w, h, dr, mat, th=0.0, sx=sx, s0=-1.0, s1=1.0):
        o = grid('eye_%s%d' % (name, sx), lambda s_, t_: almond(lerp(s0, s1, s_), lerp(t0, t1, t_), sx, w, h, dr), 10, 4, mat, HEAD, center=cenH)
        finish_panel(o, th, 0.0)
        eparts.append(o)
    eye_part('sock', -1, 1, EW + 0.018, EH + 0.014, 0.0003, 'inner', 0.0012)
    # the glowing lens shows below the lid: a serene, half-lidded gaze
    # glowing iris in dark glass: a gaze, not a blank lamp
    io = grid('eye_iris%d' % sx, lambda s_, t_, sx=sx: faceAt(sx * EYE_X + 0.064 * t_ * math.cos(2 * PI * s_), EYE_Y + 0.006 + 0.062 * t_ * math.sin(2 * PI * s_), 0.0009), 14, 2, 'eye', HEAD, center=cenH)
    eparts.append(io)
    eye_part('lid', 0.46, 1.12, EW + 0.01, EH + 0.008, 0.0024, 'armor', 0.0014)
    eparts.append(strip('eye_lash%d' % sx, lambda t, sx=sx: almond(lerp(-0.95, 1.32, t), 0.48 + 0.5 * sstep(0.78, 1.0, t), sx, EW + 0.01, EH + 0.008, 0.0036), 14,
                        lambda t: 0.0006 + 0.0009 * math.sin(PI * min(1.0, t * 1.06)), 0.0009,
                        lambda t, sx=sx: tuple(Vector(almond(lerp(-0.95, 1.32, t), 0.6, sx, EW, EH, 0.0)) - HC), 'inner', HEAD))
eo = join_all(eparts, 'eyes_mesh')
K.parent_keep(eo, EYES)

# ---- faceplate (zone head, falls last): porcelain mask. Denser columns at the centre (nose, lips).
def mask_half(e):
    return ctab([(-1.3, 0.25), (-1.1, 0.6), (-0.8, 0.95), (-0.4, 1.16), (0.0, 1.22), (0.25, 1.1), (0.45, 0.9), (0.7, 0.6)], e)
mask_top = lambda a: 0.6 - 0.12 * (a / 0.9) ** 2
def mask_fn(s, t):
    u = lerp(-1, 1, s)
    u = 0.62 * u + 0.38 * u ** 3
    e0 = lerp(-1.28, mask_top(u * 0.9), t)
    return headP(u * mask_half(e0), e0, 0.0)
P = []
fo = grid('face', mask_fn, 32, 36, 'armor', HEAD, center=cenH)
finish_panel(fo, 0.006, 0.0)
mark_soft(fo)
P.append(fo)
# lips: sculpted polished-silver lips (Cupid's bow, fuller lower lip) with a dark mouth line
UPL = [(0.25, -0.578), (0.17, -0.533), (0.1, -0.5), (0.055, -0.487), (0.0, -0.503), (-0.055, -0.487), (-0.1, -0.5), (-0.17, -0.533),
       (-0.25, -0.578), (-0.12, -0.581), (0.0, -0.59), (0.12, -0.581)]
LOL = [(0.235, -0.586), (0.12, -0.594), (0.0, -0.597), (-0.12, -0.594), (-0.235, -0.586), (-0.17, -0.635), (-0.085, -0.668), (0.0, -0.675),
       (0.085, -0.668), (0.17, -0.635)]
lipS = lambda p, q, dr: faceAt(p, q, dr)
for nm, c, ol, full in (('lipU', (0.0, -0.538), UPL, 0.0028), ('lipL', (0.0, -0.628), LOL, 0.0038)):
    lo_ = blob(nm, lipS, c, ol, 12, 0.0004, 0.0025, 'trim', HEAD, warp=lambda rho, u, full=full: full * (1 - rho * rho) ** 0.7, bev=0.0, center=cenH)
    mark_soft(lo_)
    P.append(lo_)
P.append(strip('mouth', lambda t: faceAt(lerp(-0.24, 0.24, t), -0.586 - 0.006 * math.sin(PI * t), 0.0012), 14,
               lambda t: 0.0004 + 0.0004 * math.sin(PI * t), 0.0008, lambda t: (0, 0, 1), 'inner', HEAD))
make_plate('face', P, 'face', 'head', 'head', 0, (0, 0.15, 0.08))

# ---- sculpted updo (head.crown, headOuter 0): smooth swept waves converging on a chignon at the back
# of the crown, gold circlet across the forehead
CHIG = Vector((0.0, HC.y + 0.062, -0.074))
def hairline(a):
    b = abs(a)
    return ctab([(0.0, 0.57), (0.5, 0.53), (0.8, 0.43), (0.98, 0.22), (1.12, 0.05), (1.4, 0.12), (1.85, 0.0), (2.3, -0.28), (2.8, -0.45), (PI, -0.5)], b)
def capP(a, e, dr=0.0):
    p = Vector(headP(a, e, dr + 0.0068))
    # broad swept waves (8 around the head, smooth: >= 6 samples per wave)
    wave = 0.0022 * (0.5 + 0.5 * math.cos(a * 8 + 1.2 * e)) ** 2 * (1 - sstep(0.95, 1.3, e))
    p += (p - HC).normalized() * wave
    return tuple(p)
def cap_fn(s, t):
    a = lerp(-PI, PI, s)
    return capP(a, lerp(hairline(a), 1.5, t ** 0.85))
P = []
co = grid('hair', cap_fn, 36, 9, 'armor', HEAD, center=cenH)
finish_panel(co, 0.008, 0.0)
mark_soft(co)
P.append(co)
def bun(s, t):
    th = lerp(0.0, PI, t); ph = lerp(-PI, PI, s)
    r = 1 - 0.05 * (0.5 + 0.5 * math.cos(2 * ph + 4 * th)) ** 2 * math.sin(th)
    v = Vector((math.sin(th) * math.cos(ph) * 0.044 * r, math.cos(th) * 0.032 * r, math.sin(th) * math.sin(ph) * 0.041 * r))
    c, sn = math.cos(-0.7), math.sin(-0.7)
    v = Vector((v.x, v.y * c - v.z * sn, v.y * sn + v.z * c))
    return tuple(CHIG + Vector((0, 0.028, -0.022)) + v)
bo = grid('bun', bun, 16, 7, 'armor', HEAD, center=lambda p: tuple(CHIG + Vector((0, 0.028, -0.022))))
mark_soft(bo)
P.append(bo)
import mathutils
bb = revolve('bunBand', [(0.036, -0.004), (0.039, 0.0), (0.036, 0.004)], (0, 0, 0), seg=24, material='gold', parent=HEAD)
bb.matrix_world = mathutils.Matrix.Translation(G(*(CHIG + Vector((0, 0.004, -0.002))))) @ K.GR(-0.7, 0, 0)
P.append(bb)
P.append(strip('pin', lambda t: tuple(CHIG + Vector((lerp(-0.064, 0.064, t), 0.03 + 0.01 * math.sin(PI * t), -0.03))), 10, lambda t: 0.0022, 0.0022, lambda t: (0, 1, -0.6), 'gold', HEAD))
P.append(strip('circlet', lambda t: capP(lerp(-0.9, 0.9, t), hairline(lerp(-0.9, 0.9, t)) + 0.035, 0.0034), 18, lambda t: 0.0024, 0.0026,
               lambda t: Vector(capP(lerp(-0.9, 0.9, t), 0.6)) - HC, 'gold', HEAD))
top = Vector(capP(0, 0.605, 0.004))
P.append(strip('peak', lambda t: capP(0, lerp(0.6, 0.86, t), 0.0045), 10, lambda t: 0.007 * (1 - 0.85 * t), 0.0032, lambda t: (0, 0.3, 1), 'gold', HEAD))
P.append(K.sphere('gem', 1.0, at=tuple(top + Vector((0, -0.002, 0.0045))), material='gold', parent=HEAD, seg=10, rings=6, scale=(0.0048, 0.0075, 0.0032)))
make_plate('head.crown', P, 'head.crown', 'headOuter', 'head', 0, (0, 0.25, -0.07))

# ---- head shell (headOuter 1): teardrop ear receptors (sweeping back) + nape guard
P = []
EAR = [(-0.2, 0.08), (0.1, 0.1), (0.38, -0.02), (0.46, -0.24), (0.32, -0.42), (0.04, -0.44), (-0.22, -0.3), (-0.28, -0.1)]
for sx in (1, -1):
    c = (sx * (PI / 2 + 0.05), -0.17)
    pts = [(sx * (PI / 2 + da), e) for da, e in EAR]
    if sx < 0: pts = pts[::-1]
    P.append(blob('ear%d' % sx, headP, c, pts, 10, 0.008, 0.008, 'armor2', HEAD, center=cenH, warp=lambda rho, u: 0.007 * (1 - rho * rho)))
    P.append(blob_rim('earG%d' % sx, headP, c, pts, 0.0, 1.0, 0.88, 1.0, 26, 0.0095, 0.003, 'gold', HEAD, center=cenH))
NAPE = [(PI - 0.7, -0.4), (PI, -0.44), (PI + 0.7, -0.4), (PI + 0.6, -0.8), (PI, -1.04), (PI - 0.6, -0.8)]
P.append(blob('nape', headP, (PI, -0.7), NAPE, 10, 0.007, 0.009, 'armor2', HEAD, center=cenH, warp=lambda rho, u: 0.004 * (1 - rho * rho)))
make_plate('head.shell', P, 'head.shell', 'headOuter', 'head', 1, (0, 0.17, -0.04))

# ============================================================== ARMS (stage 2)
# armU.<s>: origin = shoulder joint, arm along -Y (elbow at -0.50); armF.<s>: origin = elbow, wrist at -0.46.
# +Z = back of the hand / emitter side, -Z = elbow point, +sx X = outside. Plates: upperArm (upperArm 0),
# deltoid (upperArm 1), forearm (forearm 0), elbowCap (forearm 1). Mesh nodes vane.1 / vane.-1 = the
# emitter vanes (origin = hinge, opened about Y by sov_arm with the charge).
ARM_U, ARM_F = 0.5, 0.46
SEGS = {}
def build_arm(sx):
    sd = 'L' if sx > 0 else 'R'
    AU = K.segment('armU_' + sd)
    SEGS['armU_' + sd] = (AU, (sx * 0.3, 0.7, -0.01))
    UA = [(-0.53, 0.033, 0.032), (-0.47, 0.037, 0.035), (-0.4, 0.042, 0.039), (-0.3, 0.048, 0.044), (-0.2, 0.053, 0.048),
          (-0.12, 0.056, 0.051), (-0.06, 0.055, 0.052), (0.0, 0.051, 0.049), (0.04, 0.045, 0.045)]
    SU = limb(UA, lambda phi, y: 0.0045 * g(y + 0.25, 0.1) * max(0.0, math.cos(phi)) ** 2 + 0.004 * g(y + 0.3, 0.12) * max(0.0, -math.cos(phi)) ** 2)
    fr = []
    fr.append(K.sphere('u_ball' + sd, 0.049, at=(0, 0, 0), material='frame', parent=AU, seg=12, rings=8))
    fr.append(revolve('u_gimbal' + sd, [(0.049, -0.006), (0.054, 0.0), (0.049, 0.006)], (0, 0, 0), axis='x', seg=16, material='frame', parent=AU))
    fr.append(grid('u_core' + sd, lambda s, t: SU(lerp(-PI, PI, s), lerp(-0.49, -0.03, t), -0.012), 10, 5, 'frame', AU))
    for k in ():
        fr.append(strip('u_seam%s%d' % (sd, k), lambda t, k=k: SU(k * PI / 2, lerp(-0.42, -0.13, t), -0.009), 8, lambda t: 0.0026, 0.003, lambda t, k=k: (k, 0, 0), 'glow', AU))
    # elbow: lenticular hub, gold bearing rings, a slim linkage on the back
    fr.append(lens_hub('u_elb' + sd, (0, -ARM_U, 0), 0.029, 0.038, 'x', 12, 'frame', AU))
    for k in (1, -1):
        fr.append(revolve('u_elbG%s%d' % (sd, k), [(0.023, k * 0.033), (0.0275, k * 0.0355), (0.023, k * 0.038)], (0, -ARM_U, 0), axis='x', seg=12, material='frame', parent=AU))
    fr.append(K.cyl('u_link' + sd, 0.0055, 0.1, at=(0, -0.43, -0.036), axis='y', material='frame', parent=AU, seg=8))
    join_all(fr, 'armU_frame' + sd)
    # sleeve: front / back shells (seams + light lines at the sides), the top dips at the front under the
    # pauldron, gold piping above the elbow
    top = lambda phi: -0.075 - 0.035 * math.cos(phi)
    bot = lambda phi: -0.432 + 0.012 * math.cos(phi)
    # the seams spiral gently around the arm (interlocking, not a split tube)
    tw = lambda t: sx * 0.32 * (t - 0.5)
    P = [panel('ua_f' + sd, SU, lambda t: -1.43 + tw(t), lambda t: 1.43 + tw(t), bot, top, 14, 10, 0.0, 0.009, 'armor', AU),
         panel('ua_b' + sd, SU, lambda t: 1.5 + tw(t), lambda t: 2 * PI - 1.5 + tw(t), bot, lambda phi: -0.1, 14, 10, 0.0, 0.009, 'armor', AU),
         ring('ua_g' + sd, SU, lambda phi: bot(phi) + 0.009, lambda phi: bot(phi) + 0.0155, 24, 0.0032, 0.003, 'gold', AU)]
    make_plate('upperArm.' + sd, P, 'upperArm', 'upperArm', 'arm', 0, (0, -ARM_U * 0.45, 0))
    # deltoid: a pearl leaf lame on the outside, tapering into a tongue down the arm, gold lower rim
    DL = [(0.0, -0.005), (0.6, -0.02), (0.95, -0.075), (0.8, -0.165), (0.38, -0.25), (0.0, -0.3), (-0.38, -0.25), (-0.8, -0.165), (-0.95, -0.075), (-0.6, -0.02)]
    pts = [(sx * (PI / 2 + dp), y) for dp, y in DL]
    c = (sx * PI / 2, -0.12)
    P = [blob('delt' + sd, SU, c, pts, 12, 0.011, 0.008, 'armor2', AU, warp=lambda rho, u: 0.006 * (1 - rho * rho)),
         ]
    make_plate('deltoid.' + sd, P, 'deltoid', 'upperArm', 'arm', 1, (sx * 0.03, -0.07, 0))

    AF = K.segment('armF_' + sd)
    SEGS['armF_' + sd] = (AF, (sx * 0.3, 0.2, -0.01))
    FA = [(-0.47, 0.026, 0.023), (-0.44, 0.028, 0.025), (-0.38, 0.032, 0.028), (-0.28, 0.039, 0.034), (-0.17, 0.045, 0.04),
          (-0.08, 0.046, 0.042), (-0.02, 0.042, 0.04), (0.04, 0.038, 0.038)]
    SF = limb(FA)
    fr = []
    fr.append(grid('f_core' + sd, lambda s, t: SF(lerp(-PI, PI, s), lerp(-0.44, -0.03, t), -0.011), 10, 5, 'frame', AF))
    # integrated emitter: a recessed channel along the back of the forearm with glowing coils
    fr.append(panel('f_chan' + sd, SF, const(-0.52), const(0.52), const(-0.425), const(-0.06), 6, 8, -0.006, 0.003, 'frame', AF, bev=0))
    for i in range(7):
        yc = -0.1 - i * 0.045
        fr.append(panel('f_coil%s%d' % (sd, i), SF, const(-0.34), const(0.34), const(yc - 0.009), const(yc + 0.009), 5, 1, -0.0035, 0.003, 'energy', AF, bev=0))
    fr.append(revolve('f_wrist' + sd, [(0.025, -0.006), (0.029, -0.003), (0.029, 0.003), (0.025, 0.006)], (0, -0.452, 0), seg=18, material='frame', parent=AF))
    join_all(fr, 'armF_frame' + sd)
    # gauntlet: inner / outer shells leaving the emitter channel open (lens-shaped opening), gold cuff
    pa = lambda t: 0.4 + 0.12 * math.sin(PI * t)
    ya = const(-0.43)
    yb = lambda phi: -0.05 - 0.02 * max(0.0, -math.cos(phi)) + 0.075 * sstep(0.35, 1.0, sx * math.sin(phi))   # outer fan over the elbow
    P = [panel('fa_a' + sd, SF, pa, const(PI - 0.035), ya, yb, 12, 10, 0.002, 0.009, 'armor', AF),
         panel('fa_b' + sd, SF, const(-PI + 0.035), lambda t: -pa(t), ya, yb, 12, 10, 0.002, 0.009, 'armor', AF)]
    for k in (1, -1):
        P.append(strip('fa_g%s%d' % (sd, k), lambda t, k=k: SF(k * (pa(t) + 0.012), lerp(-0.425, -0.07, t), 0.0035), 14, lambda t: 0.0028, 0.0028,
                       lambda t, k=k: (math.sin(k * pa(t)), 0, math.cos(pa(t))), 'gold', AF))
    make_plate('forearm.' + sd, P, 'forearm', 'forearm', 'arm', 0, (0, -ARM_F * 0.5, 0))
    # elbow cop: pointed pearl cowter over the back of the elbow hub
    EC = [(0.0, 0.065), (0.5, 0.05), (0.95, 0.005), (0.85, -0.055), (0.42, -0.095), (0.0, -0.125), (-0.42, -0.095), (-0.85, -0.055), (-0.95, 0.005), (-0.5, 0.05)]
    pts = [(PI + dp, y) for dp, y in EC]
    P = [blob('ecap' + sd, SF, (PI, -0.025), pts, 12, 0.009, 0.008, 'armor2', AF, warp=lambda rho, u: 0.008 * (1 - rho * rho))]
    make_plate('elbowCap.' + sd, P, 'elbowCap', 'forearm', 'arm', 1, (0, 0, -0.03))
    # emitter vanes: curved blades over the channel, hinged along their outer edge
    for k in (1, -1):
        hy = -0.25
        hr = SF(0.44, hy, 0.0065)
        lo_, hi_ = (lambda t: 0.44 - 0.41 * math.sin(PI * t) ** 0.6), (lambda t: 0.44)
        if k > 0:
            v = panel('vane%s%d' % (sd, k), SF, lo_, hi_, const(-0.39), const(-0.11), 6, 8, 0.0065, 0.004, 'armor2', AF)
        else:
            v = panel('vane%s%d' % (sd, k), SF, lambda t: -0.44, lambda t: -lo_(t), const(-0.39), const(-0.11), 6, 8, 0.0065, 0.004, 'armor2', AF)
        K.apply_mods(v)
        K.set_origin(v, (k * hr[0], hy, hr[2]))
        v['pd_node'] = 'vane.%d' % k

# ============================================================== LEGS (stage 2)
# pelvis: origin = waist joint (legs' pelvis node), hips at (+-0.11, -0.10, 0); thigh.<s> origin = hip,
# knee at -0.58; shin.<s> origin = knee, ankle at -0.57; foot.<s> origin = ankle, ground at -0.15,
# heel emitter (hover flare) at (0, -0.14, -0.062).
LEG_T, LEG_S, LEG_AH = 0.58, 0.57, 0.15
PV = K.segment('pelvis')
SEGS['pelvis'] = (PV, (0, 0, 0))
PH = [(-0.29, 0.122, 0.086), (-0.22, 0.155, 0.11), (-0.15, 0.17, 0.122), (-0.08, 0.166, 0.12), (-0.01, 0.143, 0.104), (0.05, 0.112, 0.085), (0.09, 0.104, 0.078)]
SP = limb(PH, lambda phi, y: 0.014 * g(y + 0.16, 0.07) * g(abs(phi) - 2.65, 0.45))
fr = [grid('p_core', lambda s, t: SP(lerp(-PI, PI, s), lerp(-0.27, 0.07, t), -0.016), 18, 6, 'frame', PV),
      ring('p_glow', SP, -0.004, 0.003, 32, -0.006, 0.003, 'glow', PV)]
for sx in (1, -1):
    fr.append(lens_hub('p_hip%d' % sx, (sx * 0.15, -0.1, 0), 0.05, 0.022, 'x', 12, 'frame', PV))
join_all(fr, 'pelvis_frame')
ptop = lambda phi: 0.045 - 0.03 * g(phi, 0.55)
vlow = lambda phi: -0.215 + 0.115 * sstep(0.0, 0.8, abs(phi))
P = [panel('pf', SP, const(-0.86), const(0.86), vlow, ptop, 14, 8, 0.004, 0.011, 'armor', PV,
           warp=lambda phi, y, s, t: 0.004 * (1 - (2 * s - 1) ** 2)),
     panel('pfG', SP, const(-0.83), const(0.83), lambda phi: vlow(phi) + 0.011, lambda phi: vlow(phi) + 0.0175, 18, 1, 0.0085, 0.003, 'gold', PV, bev=0)]
make_plate('pelvis.F', P, 'pelvis.F', 'pelvis', 'legs', 0, (0, -0.1, 0.12))
for sx in (1, -1):
    sd = 'L' if sx > 0 else 'R'
    p0, p1 = (0.82, 2.25) if sx > 0 else (-2.25, -0.82)
    hlow = lambda phi: -0.195 - 0.03 * g(abs(phi) - 1.5, 0.4)
    q0, q1 = (1.0, 2.05) if sx > 0 else (-2.05, -1.0)
    P = [panel('hip' + sd, SP, const(p0), const(p1), hlow, ptop, 10, 8, 0.004, 0.011, 'armor', PV),
         panel('fauld' + sd, SP, const(q0), const(q1), const(-0.245), const(-0.13), 8, 5, 0.016, 0.009, 'armor2', PV,
               warp=lambda phi, y, s, t: 0.008 * (1 - t))]
    make_plate('hip.' + sd, P, 'hip.' + sd, 'pelvis', 'legs', 1, (sx * 0.17, -0.11, 0))
P = [panel('pb', SP, const(2.2), const(2 * PI - 2.2), const(-0.25), ptop, 12, 8, 0.004, 0.011, 'armor', PV)]
make_plate('pelvis.B', P, 'pelvis.B', 'pelvis', 'legs', 2, (0, -0.11, -0.12))

def build_leg(sx):
    sd = 'L' if sx > 0 else 'R'
    region = 'legL' if sx > 0 else 'legR'
    TG = K.segment('thigh_' + sd)
    SEGS['thigh_' + sd] = (TG, (sx * 0.11, -0.1, 0))
    TH = [(-0.6, 0.045, 0.048), (-0.54, 0.049, 0.052), (-0.45, 0.058, 0.061), (-0.33, 0.071, 0.072), (-0.2, 0.083, 0.082),
          (-0.1, 0.091, 0.088), (-0.03, 0.092, 0.087), (0.03, 0.088, 0.083)]
    ST = limb(TH, lambda phi, y: 0.007 * g(y + 0.17, 0.11) * max(0.0, sx * math.sin(phi)) + 0.004 * g(y + 0.3, 0.1) * max(0.0, math.cos(phi)))
    fr = [K.sphere('t_ball' + sd, 0.05, at=(0, 0, 0), material='frame', parent=TG, seg=10, rings=6),
          grid('t_core' + sd, lambda s, t: ST(lerp(-PI, PI, s), lerp(-0.56, -0.03, t), -0.014), 12, 6, 'frame', TG),
          lens_hub('t_knee' + sd, (0, -LEG_T, 0), 0.031, 0.042, 'x', 12, 'frame', TG),
          K.cyl('t_link' + sd, 0.006, 0.12, at=(0, -0.5, -0.047), axis='y', material='frame', parent=TG, seg=8)]
    for k in (1, -1):
        if False: fr.append(strip('t_seam%s%d' % (sd, k), lambda t, k=k: ST(k * PI / 2, lerp(-0.5, -0.12, t), -0.01), 8, lambda t: 0.0028, 0.003, lambda t, k=k: (k, 0, 0), 'glow', TG))
        fr.append(revolve('t_kneeG%s%d' % (sd, k), [(0.025, k * 0.036), (0.03, k * 0.039), (0.025, k * 0.042)], (0, -LEG_T, 0), axis='x', seg=12, material='frame', parent=TG))
    join_all(fr, 'thigh_frame' + sd)
    ttop = lambda phi: -0.05 - 0.03 * math.cos(phi) + 0.03 * sx * math.sin(phi)
    P = [panel('th_f' + sd, ST, const(-1.4), const(1.4), lambda phi: -0.515 - 0.035 * g(phi, 0.45), ttop, 14, 10, 0.0, 0.011, 'armor', TG,
               warp=lambda phi, y, s, t: 0.003 * g(phi, 0.3)),
         panel('th_b' + sd, ST, const(PI - 1.45), const(PI + 1.45), const(-0.5), const(-0.07), 14, 10, 0.0, 0.011, 'armor', TG)]
    make_plate('thigh' + sd, P, 'thigh' + sd, 'thigh', region, 0, (0, -LEG_T * 0.45, 0.02))
    TL = [(0.0, -0.07), (0.55, -0.1), (0.78, -0.2), (0.7, -0.32), (0.4, -0.42), (0.0, -0.47), (-0.4, -0.42), (-0.7, -0.32), (-0.78, -0.2), (-0.55, -0.1)]
    pts = [(sx * (PI / 2 + dp), y) for dp, y in TL]
    c = (sx * PI / 2, -0.25)
    P = [blob('thx' + sd, ST, c, pts, 12, 0.012, 0.009, 'armor2', TG, warp=lambda rho, u: 0.006 * (1 - rho * rho)),
         blob_rim('thxG' + sd, ST, c, pts, 0.24, 0.76, 0.9, 1.0, 18, 0.0128, 0.003, 'gold', TG)]
    make_plate('thigh%s.X' % sd, P, 'thigh%s.X' % sd, 'thigh', region, 1, (sx * 0.07, -LEG_T * 0.4, 0))

    SN = K.segment('shin_' + sd)
    SEGS['shin_' + sd] = (SN, (sx * 0.11, -0.68, 0))
    SH = [(-0.58, 0.027, 0.029), (-0.52, 0.029, 0.031), (-0.44, 0.033, 0.035), (-0.32, 0.041, 0.045), (-0.2, 0.047, 0.053),
          (-0.1, 0.047, 0.051), (-0.02, 0.043, 0.046), (0.07, 0.042, 0.044)]
    SS = limb(SH, lambda phi, y: 0.006 * g(y + 0.19, 0.09) * max(0.0, -math.cos(phi)), back=1.06)
    fr = [grid('s_core' + sd, lambda s, t: SS(lerp(-PI, PI, s), lerp(-0.55, -0.04, t), -0.012), 10, 6, 'frame', SN),
          ]
    join_all(fr, 'shin_frame' + sd)
    P = [panel('sh_f' + sd, SS, const(-1.5), const(1.5), lambda phi: -0.52 - 0.032 * g(phi, 0.4), lambda phi: -0.08 + 0.025 * g(phi, 0.35), 12, 10, 0.0, 0.011, 'armor', SN,
               warp=lambda phi, y, s, t: 0.005 * g(phi, 0.22)),
         panel('sh_b' + sd, SS, const(PI - 1.5), const(PI + 1.5), const(-0.48), const(-0.1), 12, 9, -0.002, 0.01, 'armor', SN),
         ]
    make_plate('shin' + sd, P, 'shin' + sd, 'shin', region, 0, (0, -LEG_S * 0.5, 0))
    KC = [(0.0, 0.075), (0.5, 0.062), (0.85, 0.02), (0.8, -0.04), (0.45, -0.08), (0.0, -0.11), (-0.45, -0.08), (-0.8, -0.04), (-0.85, 0.02), (-0.5, 0.062)]
    P = [blob('kcop' + sd, SS, (0.0, -0.005), KC, 12, 0.012, 0.009, 'armor2', SN, warp=lambda rho, u: 0.009 * (1 - rho * rho)),
         ]
    make_plate('knee' + sd, P, 'knee' + sd, 'shin', region, 1, (0, 0.0, 0.045))

    FT = K.segment('foot_' + sd)
    SEGS['foot_' + sd] = (FT, (sx * 0.11, -1.25, 0))
    # arched high-heeled foot: the sole rises from the ball to the heel, the heel is the hover emitter
    SOLE = [(0.0, -0.075, -0.062), (0.12, -0.05, -0.075), (0.3, 0.0, -0.1), (0.5, 0.06, -0.13), (0.68, 0.12, -0.146), (0.84, 0.18, -0.15), (1.0, 0.25, -0.15)]
    HH = [(0.0, 0.02), (0.1, 0.05), (0.3, 0.085), (0.5, 0.062), (0.7, 0.04), (0.86, 0.026), (1.0, 0.006)]
    WW = [(0.0, 0.012), (0.1, 0.026), (0.3, 0.035), (0.5, 0.037), (0.7, 0.038), (0.86, 0.029), (1.0, 0.004)]
    solez = lambda u: ctab([(a, b) for a, b, c in SOLE], u)
    soley = lambda u: ctab([(a, c) for a, b, c in SOLE], u)
    def shoe(s, t, dr=0.0):
        th = lerp(-2.75, 2.75, s)
        w, h = ctab(WW, t) + dr, ctab(HH, t) + dr
        return (math.sin(th) * w, soley(t) + 0.004 + h * 0.5 * (1 + math.cos(th)), solez(t))
    fr = [lens_hub('a_hub' + sd, (0, 0, 0), 0.028, 0.034, 'x', 12, 'frame', FT),
          grid('a_sole' + sd, lambda s, t: (lerp(-1, 1, s) * (ctab(WW, t) * 0.9), soley(t) + 0.002, solez(t)), 4, 12, 'frame', FT, out=(0, -1, 0)),
          revolve('a_heel' + sd, [(0.001, 0.05), (0.016, 0.046), (0.019, 0.02), (0.016, -0.015), (0.0125, -0.036), (0.0125, -0.04), (0.001, -0.041)], (0, -0.098, -0.062), seg=12, material='frame', parent=FT),
          revolve('a_heelE' + sd, [(0.0128, -0.032), (0.0135, -0.036), (0.0128, -0.04)], (0, -0.098, -0.062), seg=12, material='energy', parent=FT)]
    finish_panel(fr[1], 0.008, 0.0)
    join_all(fr, 'foot_frame' + sd)
    so = grid('shoe' + sd, lambda s, t: shoe(s, t), 14, 13, 'armor', FT, center=lambda p: (0, soley(0.5) + 0.02, solez(0.5)))
    finish_panel(so, 0.006, 0.0)
    cuff = revolve('cuff' + sd, [(0.031, -0.045), (0.036, -0.03), (0.035, -0.012), (0.031, -0.002)], (0, 0, 0.004), seg=14, material='armor', parent=FT)
    pass
    make_plate('foot' + sd, [so, cuff], 'foot' + sd, 'foot', region, 0, (0, -0.08, 0.06))

for sx in (1, -1):
    build_arm(sx)
    build_leg(sx)

# assemble for AO / preview (the runtime ignores segment transforms: children are in segment space)
HEAD.location = G(0, 0.9, 0)
for nm, (seg, at) in SEGS.items():
    seg.location = G(*at)
bpy.context.view_layer.update()
smooth_all2()
stats()
_bake = K.bake_ao
def _bake2(*a, **k):
    _bake(0.12, 128, 0.5)
    soft = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name in ('face', 'head.crown', 'h_frame')]
    smooth_ao(soft, 4, 0.35)
K.bake_ao = _bake2
K.finish('sovereign')
render_views('sovereign', (0, 1.05, 0.02), 0.36, {'face_front': (0, 0, 1), 'face_q34': (0.6, 0.12, 0.8), 'face_side': (1, 0.05, 0)}, prefix='sovereign_head')
render_views('sovereign', (0, 0.55, 0.0), 1.0, {'front': (0, 0.05, 1), 'q34': (0.6, 0.15, 0.8), 'back': (0, 0.1, -1)}, prefix='sovereign_torso')
render_views('sovereign', (0, -0.25, 0.0), 2.6, {'full_front': (0, 0.05, 1), 'full_q34': (0.6, 0.15, 0.8), 'full_side': (1, 0.05, 0)}, prefix='sovereign_body')
render_views('sovereign', (0.3, 0.35, 0.0), 0.8, {'armL_q34': (0.7, 0.1, 0.7), 'armL_back': (0.3, 0.1, -1)}, prefix='sovereign_arm')
render_views('sovereign', (0.0, -0.75, 0.0), 1.3, {'legs_q34': (0.6, 0.1, 0.8), 'legs_side': (1, 0.05, 0.0)}, prefix='sovereign_legs')
