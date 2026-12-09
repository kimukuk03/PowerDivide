"""
POWER DIVIDE Phase 10A - final boss "Sovereign" hybrid exterior (Agent S, stage 1: torso + head).

Segments (see src/robot/hybrid/models/sovereign.ts):
  torso  origin = waist joint (rig `spine`), +Z front, +X her left. Shoulder sockets (+-0.30, 0.70, -0.01),
         neck joint (0, 0.90, 0) = SOV_LAYOUT (sov_anim.ts).
  head   origin = neck joint, face +Z. pd_node 'eyes' (rig.expr smile squints it about its origin).
Plates (ids / zones = the Phase 9 procedural sovereign):
  chest.L / chest.R (chest 0), collar (chestOuter 1), flank.L / flank.R (chestOuter 0), back (back 0),
  shoulder.L (shoulder 0) / shoulder.R (shoulder 1), abdomen (pelvis 1), waist (pelvis 0),
  face (head 0), head.shell (headOuter 1: ear receptors + nape guard), head.crown (headOuter 0: sculpted updo + chignon + circlet).
Run: node blender/build.mjs sovereign
"""
import sys, os, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import bpy, bmesh
from mathutils import Vector
import pdkit as K
from pdkit import G
from pdkit_sov import (PI, lerp, clamp, g, sstep, ctab, grid, finish_panel, panel, const, strip, revolve, render_views, blob, blob_rim, join_all, stats, smooth_all)

K.reset()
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
F(grid('t_inner', inner_surf, 34, 24, 'frame', TORSO))

# ---- integrated core: deep sternum well with a vertical lens, visible through the seam between the bust plates
cz = lambda y: S(0, y, -0.012)[2]
F(revolve('t_coreRing', [(0.022, -0.012), (0.03, -0.004), (0.031, 0.004), (0.024, 0.008)], (0, 0.585, cz(0.585) - 0.006), axis='z', seg=24, material='trim', parent=TORSO))
F(K.sphere('t_core', 1.0, at=(0, 0.585, cz(0.585) - 0.002), material='energy', parent=TORSO, seg=16, rings=10, scale=(0.016, 0.05, 0.01)))
F(strip('t_stern', lambda t: S(0, lerp(0.44, 0.72, t), -0.008), 12, lambda t: 0.005, 0.004, lambda t: (0, 0, 1), 'glow', TORSO))

# ---- conduits: under-bust light lines, corset rings
UB = [(0.04, 0.475), (0.3, 0.447), (0.6, 0.443), (0.9, 0.465), (1.1, 0.51)]
for sx in (1, -1):
    F(strip('t_ub%d' % sx, lambda t, sx=sx: S(sx * ctab([(i / 4, p) for i, (p, _) in enumerate(UB)], t), ctab([(i / 4, q) for i, (_, q) in enumerate(UB)], t) - 0.012, -0.006), 18,
            lambda t: 0.003, 0.004, lambda t, sx=sx: (math.sin(sx * lerp(0.06, 1.1, t)), 0, math.cos(lerp(0.06, 1.1, t))), 'glow', TORSO))
LAMES = [(0.315, 0.392), (0.222, 0.298), (0.13, 0.205)]
LAME_W = [1.38, 1.26, 1.2]
chev = lambda phi: -0.045 * g(phi, 0.7)
for i, (y0, y1) in enumerate(LAMES):
    F(grid('t_ring%d' % i, lambda s, t, y0=y0, i=i: S(lerp(-LAME_W[i], LAME_W[i], s), y0 - 0.004 + chev(lerp(-LAME_W[i], LAME_W[i], s)) + 0.004 * t, -0.008), 36, 1, 'glow', TORSO))

# ---- spine: machined vertebrae in the back channel + light line
y = 0.1
while y < 0.8:
    p = S(PI, y, -0.008)
    v = K.box('t_vert', (0.03, 0.02, 0.016), at=(0, y, p[2] - 0.001), material='frame', parent=TORSO)
    K.bevel(v, 0.004, 1, 30)
    F(v)
    y += 0.05
F(strip('t_spineGlow', lambda t: S(PI, lerp(0.1, 0.78, t), -0.013), 12, lambda t: 0.0028, 0.004, lambda t: (0, 0, -1), 'glow', TORSO))

# ---- neck: slender column with silver tendons and a graphite throat sleeve
F(revolve('t_neck', [(0.06, 0.0), (0.05, 0.04), (0.04, 0.09), (0.036, 0.13), (0.037, 0.165)], (0, 0.765, -0.012), seg=24, material='armor2', parent=TORSO))
for yy in (0.83, 0.865):
    F(revolve('t_neckRing', [(0.034, -0.0025), (0.0372, 0.0), (0.034, 0.0025)], (0, yy, -0.012), seg=24, material='trim', parent=TORSO))
for sx in (1, -1):
    F(strip('t_cord%d' % sx, lambda t, sx=sx: (sx * lerp(0.03, 0.017, t), lerp(0.79, 0.93, t), lerp(0.04, 0.0, t)), 10, lambda t: 0.005 * (1 - 0.3 * t), 0.006,
            lambda t, sx=sx: (sx * 0.6, 0, 1), 'trim', TORSO))

# ---- shoulder joints: layered gimbal housings + clavicle struts
for sx in (1, -1):
    F(revolve('t_shHouse%d' % sx, [(r, h * sx) for r, h in [(0.026, -0.04), (0.052, -0.034), (0.058, -0.016), (0.056, 0.004), (0.046, 0.012), (0.038, 0.02)]], (sx * 0.245, SHY, SHZ), axis='x', seg=24, material='frame', parent=TORSO))
    F(revolve('t_shGold%d' % sx, [(r, h * sx) for r, h in [(0.059, -0.003), (0.062, 0.0), (0.059, 0.003)]], (sx * 0.236, SHY, SHZ), axis='x', seg=24, material='gold', parent=TORSO))
    F(revolve('t_shInner%d' % sx, [(r, h * sx) for r, h in [(0.04, -0.02), (0.043, 0.0), (0.039, 0.02)]], (sx * 0.275, SHY, SHZ), axis='x', seg=20, material='inner', parent=TORSO))
    F(strip('t_clav%d' % sx, lambda t, sx=sx: (sx * lerp(0.04, 0.23, t), lerp(0.79, SHY + 0.03, t) + 0.01 * math.sin(PI * t), lerp(0.055, 0.0, t)), 10,
            lambda t: 0.008, 0.011, lambda t: (0, 1, 0.2), 'frame', TORSO))

# ---- waist bearing (meets the legs' pelvis)
wb = revolve('t_waistBrg', [(0.097, -0.02), (0.103, -0.006), (0.101, 0.018), (0.093, 0.036)], (0, 0.02, 0.0), seg=32, material='trim', parent=TORSO)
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
P.append(K.sphere('jewelE', 1.0, at=(0, 0.737, jz + 0.006), material='energy', parent=TORSO, seg=10, rings=6, scale=(0.007, 0.011, 0.004)))
make_plate('collar', P, 'collar', 'chestOuter', 'torso', 1, (0, 0.8, 0.0))

# ---- flanks: two slanted rib plates per side (follow the ribs: back-high to front-low)
RIB_A = [(1.1, 0.47), (1.3, 0.44), (1.52, 0.52), (1.66, 0.63), (1.62, 0.69), (1.42, 0.69), (1.2, 0.62), (1.14, 0.56)]
RIB_B = [(1.6, 0.45), (1.8, 0.44), (2.02, 0.53), (2.1, 0.64), (2.04, 0.7), (1.86, 0.7), (1.7, 0.6), (1.64, 0.52)]
for sx in (1, -1):
    sd = 'L' if sx > 0 else 'R'
    P = [blob('ribA' + sd, S, (sx * 1.38, 0.57), mirror_pts(RIB_A, sx), 14, 0.008, 0.012, 'armor', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho)),
         blob('ribB' + sd, S, (sx * 1.86, 0.575), mirror_pts(RIB_B, sx), 14, 0.005, 0.012, 'armor2', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho))]
    make_plate('flank.' + sd, P, 'flank.' + sd, 'chestOuter', 'torso', 0, (sx * 0.17, 0.55, -0.01))

# ---- back: wing-shaped shoulder-blade plates, spine channel open between them
WING = [(2.25, 0.79), (2.6, 0.8), (3.03, 0.77), (3.06, 0.62), (2.98, 0.47), (2.75, 0.43), (2.45, 0.47), (2.2, 0.6)]
P = []
for sx in (1, -1):
    P.append(blob('wing%d' % sx, S, (sx * 2.65, 0.62), mirror_pts(WING, sx), 14, 0.006, 0.013, 'armor', TORSO, warp=lambda rho, u: 0.004 * (1 - rho * rho)))
    P.append(blob('wingS%d' % sx, S, (sx * 2.62, 0.66), mirror_pts([(2.35, 0.74), (2.75, 0.75), (2.95, 0.68), (2.85, 0.58), (2.55, 0.57), (2.37, 0.64)], sx), 12, 0.019, 0.009, 'armor2', TORSO))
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
make_plate('abdomen', [lame('lame0', 0, 'armor'), lame('lame1', 1, 'armor2')], 'abdomen', 'pelvis', 'torso', 1, (0, 0.33, 0.08))
P = [lame('lame2', 2, 'armor')]
LB = [(2.3, 0.07), (2.7, 0.06), (3.08, 0.08), (3.08, 0.37), (2.75, 0.39), (2.35, 0.35), (2.15, 0.21)]
for sx in (1, -1):
    P.append(blob('lowBack%d' % sx, S, (sx * 2.7, 0.22), mirror_pts(LB, sx), 14, 0.004, 0.012, 'armor', TORSO, warp=lambda rho, u: 0.003 * (1 - rho * rho)))
P.append(panel('belt', S, const(-1.18), const(1.18), lambda phi: LAMES[2][0] + chev(phi) + 0.005, lambda phi: LAMES[2][0] + chev(phi) + 0.011, 40, 1, 0.0175, 0.004, 'gold', TORSO, bev=0))
make_plate('waist', P, 'waist', 'pelvis', 'torso', 0, (0, 0.15, 0.04))

# ============================================================== HEAD
HEAD = K.segment('head')
HC = Vector((0.0, 0.155, 0.0))
HR = Vector((0.079, 0.12, 0.097))

def face_deform(x, y, z):
    """Unit-sphere point -> sculpted head (front = +z). Female android face: high cheekbones, narrow
    jaw and pointed chin, straight fine nose, small full lips, almond sockets."""
    if y < 0:
        t = -y
        y *= 0.93                                              # shorter lower face
        x *= 1 - 0.4 * t ** 1.6
        z *= 1 - 0.08 * t * t
    if y > 0.25:
        x *= 1 + 0.03 * (y - 0.25)
    if z > 0:
        z = z ** 0.78                                          # fuller, flatter-fronted face (not a ball)
    wf = sstep(0.1, 0.65, z)
    ax = abs(x)
    dz = 0.0
    ridge = 0.03 + 0.13 * clamp((0.06 - y) / 0.36) ** 1.3
    dz += ridge * g(x, 0.07 + 0.03 * clamp(-y / 0.3)) * sstep(-0.38, -0.27, y) * (1 - sstep(0.05, 0.2, y))
    dz += 0.04 * g(x, 0.065) * g(y - 0.02, 0.12)             # bridge
    dz -= 0.1 * g(ax - 0.36, 0.15) * g(y - 0.075, 0.09)      # eye sockets
    dz += 0.045 * g(ax - 0.3, 0.22) * g(y - 0.23, 0.065)     # brow
    dz += 0.05 * g(ax - 0.55, 0.15) * g(y + 0.07, 0.1)       # cheekbones
    dz -= 0.014 * g(ax - 0.5, 0.12) * g(y + 0.36, 0.12)      # cheek hollow (soft)
    dz += 0.05 * g(x, 0.19) * g(y + 0.53, 0.036)             # upper lip
    dz += 0.058 * g(x, 0.16) * g(y + 0.62, 0.044)            # lower lip
    dz -= 0.034 * g(x, 0.22) * g(y + 0.575, 0.011)           # lip line
    dz -= 0.018 * g(ax - 0.22, 0.04) * g(y + 0.575, 0.035)   # mouth corners
    dz -= 0.012 * g(x, 0.045) * g(y + 0.42, 0.05)            # philtrum
    dz -= 0.018 * g(x, 0.2) * g(y + 0.71, 0.04)              # chin crease
    dz += 0.07 * g(x, 0.16) * g(y + 0.84, 0.085)             # chin
    x *= 1 + 0.045 * g(ax - 0.6, 0.2) * g(y + 0.07, 0.12)    # cheekbone width
    if y > 0.3:
        y = 0.3 + (y - 0.3) * 0.84                            # lower, rounder cranium (no egg)
        z -= 0.04 * (1 - z) * sstep(0.3, 0.9, y)
    return Vector((x, y, z + dz * wf))

def headP(a, e, dr=0.0):
    """Head surface at azimuth a (0 = front, + = her left) / elevation e, offset dr (m) outward."""
    d = face_deform(math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e))
    return tuple(HC + Vector((d.x * (HR.x + dr), d.y * (HR.y + dr), d.z * (HR.z + dr))))

cenH = lambda p: tuple(HC)
hframe = []
def HF(o):
    hframe.append(o)
    return o

HF(grid('h_skull', lambda s, t: headP(lerp(-PI, PI, s), lerp(-1.35, 1.45, t), -0.006), 28, 16, 'frame', HEAD, center=cenH))
HF(revolve('h_neck', [(0.031, -0.04), (0.031, 0.02), (0.034, 0.05), (0.03, 0.08)], (0, 0.0, -0.01), seg=20, material='armor2', parent=HEAD))
HF(revolve('h_neckRing', [(0.032, -0.003), (0.0355, 0.0), (0.032, 0.003)], (0, 0.045, -0.01), seg=20, material='trim', parent=HEAD))
# side mechanics in the gap between the mask and the hair shell: graphite inlay with a fine light line
for sx in (1, -1):
    HF(grid('h_side%d' % sx, lambda s, t, sx=sx: headP(sx * lerp(1.0, 1.6, s), lerp(-0.9, 0.3, t), -0.002), 8, 10, 'frame', HEAD, center=cenH))
join_all(hframe, 'h_frame')

# eyes: almond lenses in the sockets, a named node so cutscenes can squint them (rig.expr.smile)
EYE_A, EYE_E = 0.37, 0.07
eye_c = headP(EYE_A, EYE_E)
EYES = K.node('eyes', (0, eye_c[1], 0), HEAD)
bpy.context.view_layer.update()
def almond(s, t, sx, w, h, dr):
    u = s * w
    lift = 0.03 * (s * sx * 0.5 + 0.5) ** 2
    hh = h * max(0.0, 1 - s * s) ** 0.7 * (1.0 if t > 0 else 0.7)
    return headP(sx * EYE_A + sx * u, EYE_E + lift + t * hh, dr)
EW, EH = 0.17, 0.064
for sx in (1, -1):
    def eye_part(name, t0, t1, w, h, dr, mat, th=0.0, sx=sx):
        o = grid('eye_%s%d' % (name, sx), lambda s_, t_: almond(lerp(-1, 1, s_), lerp(t0, t1, t_), sx, w, h, dr), 16, 6, mat, HEAD, center=cenH)
        finish_panel(o, th, 0.0)
        K.parent_keep(o, EYES)
    eye_part('sock', -1, 1, EW + 0.02, EH + 0.016, -0.001, 'inner', 0.0015)
    # glowing lens: only the lower ~2/3 shows under the porcelain lid (serene, half-lidded gaze)
    eye_part('lens', -1, 0.4, EW, EH, 0.001, 'eye')
    eye_part('lid', 0.28, 1.08, EW + 0.006, EH + 0.006, 0.0026, 'armor', 0.0012)
    # winged lash line along the lid edge, lifting past the outer corner
    o = strip('eye_lash%d' % sx, lambda t, sx=sx: almond(lerp(-0.95, 1.3, t), 0.3 + 0.55 * sstep(0.75, 1.0, t), sx, EW + 0.006, EH + 0.006, 0.0034), 16,
              lambda t: 0.0006 + 0.0008 * math.sin(PI * min(1.0, t * 1.08)), 0.0009, lambda t: (0, 0, 1), 'inner', HEAD)
    K.parent_keep(o, EYES)

# ---- faceplate (zone head, falls last): porcelain mask
def mask_half(e):
    return ctab([(-1.3, 0.25), (-1.1, 0.6), (-0.8, 0.95), (-0.4, 1.16), (0.0, 1.22), (0.25, 1.1), (0.45, 0.9), (0.7, 0.6)], e)
mask_top = lambda a: 0.6 - 0.12 * (a / 0.9) ** 2
P = []
fo = grid('face', lambda s, t: headP(lerp(-1, 1, s) * mask_half(lerp(-1.28, 0.62, t)), lerp(-1.28, mask_top(lerp(-1, 1, s) * 0.9), t), 0.0), 46, 54, 'armor', HEAD, center=cenH)
finish_panel(fo, 0.006, 0.0018)
P.append(fo)
P.append(strip('lips', lambda t: headP(lerp(-0.21, 0.21, t), -0.575 + 0.008 * math.sin(PI * t), 0.0004), 10, lambda t: 0.0006 * math.sin(PI * t) + 0.0002, 0.0008,
               lambda t: (0, 0, 1), 'inner', HEAD))
make_plate('face', P, 'face', 'head', 'head', 0, (0, 0.15, 0.08))

# ---- sculpted updo (head.crown, headOuter 0): close hair swept back from the face into a chignon at the
# back of the crown, fine strand grooves flowing to it, gold circlet across the forehead
CHIG = Vector((0.0, HC.y + 0.062, -0.07))       # chignon centre (head space)
def hairline(a):
    b = abs(a)
    return ctab([(0.0, 0.57), (0.5, 0.53), (0.8, 0.43), (0.98, 0.22), (1.12, 0.05), (1.4, 0.12), (1.85, 0.0), (2.3, -0.28), (2.8, -0.45), (PI, -0.5)], b)
def capP(a, e, dr=0.0):
    p = Vector(headP(a, e, dr + 0.0065))
    # strands converge on the chignon: grooves along great circles toward it
    gro = 0.0018 * (0.5 + 0.5 * math.cos(a * 22)) ** 8 * (1 - sstep(0.9, 1.25, e))
    p -= (p - HC).normalized() * gro
    return tuple(p)
def cap_fn(s, t):
    a = lerp(-PI, PI, s)
    return capP(a, lerp(hairline(a), 1.5, t ** 0.85))
P = []
co = grid('hair', cap_fn, 44, 14, 'armor', HEAD, center=cenH)
finish_panel(co, 0.008, 0.0024)
P.append(co)
# chignon: a twisted bun tilted back on the crown (silhouette at the 45 deg game camera)
def bun(s, t):
    th = lerp(0.0, PI, t); ph = lerp(-PI, PI, s)
    r = 1 - 0.035 * (0.5 + 0.5 * math.cos(2 * ph + 4 * th)) ** 6 * math.sin(th)   # two spiral grooves (twist)
    v = Vector((math.sin(th) * math.cos(ph) * 0.043 * r, math.cos(th) * 0.031 * r, math.sin(th) * math.sin(ph) * 0.04 * r))
    # tilt back ~40 deg about X (top leans back)
    c, sn = math.cos(-0.7), math.sin(-0.7)
    v = Vector((v.x, v.y * c - v.z * sn, v.y * sn + v.z * c))
    return tuple(CHIG + Vector((0, 0.028, -0.022)) + v)
bo = grid('bun', bun, 24, 10, 'armor2', HEAD, center=lambda p: tuple(CHIG + Vector((0, 0.028, -0.022))))
for f in bo.data.polygons: f.use_smooth = True
P.append(bo)
# gold band where the bun meets the hair + a jewelled pin through it
P.append(revolve('bunBand', [(0.036, -0.004), (0.039, 0.0), (0.036, 0.004)], (0, 0, 0), seg=28, material='gold', parent=HEAD))
bb = P[-1]
import mathutils
bb.matrix_world = mathutils.Matrix.Translation(G(*(CHIG + Vector((0, 0.004, -0.002))))) @ K.GR(-0.7 + PI / 2 - PI / 2, 0, 0)
P.append(strip('pin', lambda t: tuple(CHIG + Vector((lerp(-0.062, 0.062, t), 0.03 + 0.01 * math.sin(PI * t), -0.03))), 10, lambda t: 0.0022, 0.0022, lambda t: (0, 1, -0.6), 'gold', HEAD))
# gold circlet across the forehead (temple to temple), slim central peak + gem
P.append(strip('circlet', lambda t: capP(lerp(-0.9, 0.9, t), hairline(lerp(-0.9, 0.9, t)) + 0.035, 0.0032), 28, lambda t: 0.0024, 0.0026,
               lambda t: Vector(capP(lerp(-0.9, 0.9, t), 0.6)) - HC, 'gold', HEAD))
top = Vector(capP(0, 0.605, 0.004))
P.append(strip('peak', lambda t: capP(0, lerp(0.6, 0.86, t), 0.0045), 10, lambda t: 0.007 * (1 - 0.85 * t), 0.0032, lambda t: (0, 0.3, 1), 'gold', HEAD))
P.append(K.sphere('gem', 1.0, at=tuple(top + Vector((0, -0.002, 0.0045))), material='energy', parent=HEAD, seg=12, rings=8, scale=(0.0048, 0.0075, 0.0032)))
make_plate('head.crown', P, 'head.crown', 'headOuter', 'head', 0, (0, 0.25, -0.07))

# ---- head shell (headOuter 1): teardrop ear receptors (sweeping back) + nape guard
P = []
EAR = [(-0.2, 0.08), (0.1, 0.1), (0.38, -0.02), (0.46, -0.24), (0.32, -0.42), (0.04, -0.44), (-0.22, -0.3), (-0.28, -0.1)]
for sx in (1, -1):
    c = (sx * (PI / 2 + 0.05), -0.17)
    pts = [(sx * (PI / 2 + da), e) for da, e in EAR]
    if sx < 0: pts = pts[::-1]
    P.append(blob('ear%d' % sx, headP, c, pts, 12, 0.008, 0.008, 'armor2', HEAD, center=cenH, warp=lambda rho, u: 0.007 * (1 - rho * rho)))
    P.append(blob_rim('earG%d' % sx, headP, c, pts, 0.0, 1.0, 0.88, 1.0, 30, 0.0095, 0.003, 'gold', HEAD, center=cenH))
    P.append(strip('earL%d' % sx, lambda t, sx=sx: headP(sx * (PI / 2 + lerp(-0.12, 0.3, t)), lerp(-0.1, -0.3, t), 0.0165), 10,
                   lambda t: 0.0018 * math.sin(PI * (0.1 + 0.8 * t)) + 0.0006, 0.002, lambda t, sx=sx: (sx, 0, -0.3), 'glow', HEAD))
NAPE = [(PI - 0.7, -0.4), (PI, -0.44), (PI + 0.7, -0.4), (PI + 0.6, -0.8), (PI, -1.04), (PI - 0.6, -0.8)]
P.append(blob('nape', headP, (PI, -0.7), NAPE, 12, 0.007, 0.009, 'armor2', HEAD, center=cenH, warp=lambda rho, u: 0.004 * (1 - rho * rho)))
make_plate('head.shell', P, 'head.shell', 'headOuter', 'head', 1, (0, 0.17, -0.04))

# assemble for AO / preview (the runtime ignores segment transforms: children are in segment space)
HEAD.location = G(0, 0.9, 0)
bpy.context.view_layer.update()
smooth_all()
stats()
K.bake_ao.__defaults__ = (0.12, 128)   # cleaner AO on the white glaze (pdkit default 24 samples is mottled)
K.finish('sovereign')
render_views('sovereign', (0, 1.06, 0.02), 0.4, {'face_front': (0, 0, 1), 'face_q34': (0.6, 0.12, 0.8), 'face_side': (1, 0.05, 0)}, prefix='sovereign_head')
render_views('sovereign', (0, 0.55, 0.0), 1.0, {'front': (0, 0.05, 1), 'q34': (0.6, 0.15, 0.8), 'back': (0, 0.1, -1)}, prefix='sovereign_torso')
