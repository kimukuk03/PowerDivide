"""
POWER DIVIDE Phase 10A - helpers for the lower-tier scrap robot kit (owner: agent L).

Builds on pdkit (coordinates, materials, segments) and pdkit_upper (lathe, cylAB, tube, patch, join,
autosharp, closeup), read-only. Additions:
- sheet():   cut steel sheet from an arbitrary 2D outline (notches, torn corners) mapped onto a surface
             S(u, v) -> game point, with real FOLD lines (the outline is split along each fold so the
             crease is a mesh edge), solidified + bevelled rim.
- sweep():   rectangular flat bar / strap / I-beam flange swept along a smooth path (ribs, straps).
- gear():    extruded spur gear (teeth) on a game axis.
- ram():     hydraulic ram with clevis lugs + pins.
- wear():    per-vertex colour zones (grime, rust, weld burn, faded paint, dark inner parts) stored in a
             'tint' attribute; finish_kit() multiplies it with the baked AO into COLOR_0.
- finish_kit(): autosharp, box-projected UVs (the game's tier wear texture tiles over them), AO bake,
             AO x tint, glTF export WITH texcoords (pdkit.finish exports none).
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix, noise
import pdkit as K
from pdkit import G
from pdkit_upper import lathe as _lathe, prism as _prism, boxr as _boxr, cylAB as _cylAB, tube as _tube, join as ujoin, autosharp, bake_xform, finish_solid, sstep, clamp, lerp, patch

PI = math.pi
import sys as _sys
DBG = '--dbg' in _sys.argv

# ------------------------------------------------------------------ preview colours (player-like palette)
PREV = {
    'armor': (0.58, 0.6, 0.63), 'armor2': (0.5, 0.47, 0.38), 'rust': (0.42, 0.25, 0.15), 'frame': (0.34, 0.32, 0.3),
    'rod': (0.65, 0.67, 0.7), 'core': (0.2, 0.85, 1.0), 'eye': (0.3, 1.0, 0.65), 'cloth': (0.3, 0.25, 0.18),
}


def M(key):
    return K.mat(key, PREV.get(key))


# ------------------------------------------------------------------ small vector helpers
def V3(p):
    return Vector((p[0], p[1], p[2]))


def gpos(o, v):
    """World (blender) vertex -> game Vector."""
    w = o.matrix_world @ v
    return Vector((w.x, w.z, -w.y))


def nz(p, s=6.0, seed=0.0):
    return noise.noise(Vector((p.x * s + seed * 13.1, p.y * s - seed * 7.3, p.z * s + seed * 3.7)))


# ------------------------------------------------------------------ vertex colour zones
RUST_T = (0.74, 0.47, 0.3)


def _mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def wear_fn(kind, seed=0.0, lo=None, hi=None):
    """Tint rule (p, n) -> rgb by zone kind."""
    def h01(p):
        if lo is None:
            return 0.5
        return clamp((p.y - lo.y) / max(1e-4, hi.y - lo.y))

    def fn(p, n):
        g = 1.0 - 0.16 * (0.5 + 0.5 * nz(p, 7.0, seed))         # grime blotches
        g *= 1.0 - 0.14 * max(0.0, -n.y)                         # dirt under overhangs
        if kind == 'frame':
            return (g, g * 0.98, g * 0.95)
        if kind == 'dark':
            v = 0.52 * g
            return (v, v, v * 0.97)
        if kind == 'hose':
            v = 0.42 * g
            return (v, v, v)
        if kind == 'steel':                                      # bearing rings, gears (darker chrome)
            v = 0.7 * (0.9 + 0.1 * g)
            return (v, v, v * 1.0)
        if kind == 'chrome':
            return (1.0, 1.0, 1.0)
        if kind == 'burn':                                       # weld bead / heat tint
            k = 0.5 + 0.5 * nz(p, 30.0, seed)
            return _mix((0.36, 0.33, 0.31), (0.55, 0.46, 0.36), k)
        # sheets ---------------------------------------------------------
        base = {'paint': (1.0, 1.0, 1.0), 'blue': (0.78, 0.86, 0.95), 'green': (0.82, 0.9, 0.78),
                'yellow': (1.0, 0.92, 0.66), 'bare': (0.8, 0.79, 0.77), 'rusty': (0.92, 0.86, 0.8),
                'rust': (1.0, 1.0, 1.0)}.get(kind, (1.0, 1.0, 1.0))
        t = h01(p)
        # rust creeps up from the lower edge + patches by noise
        r = sstep(0.25, 0.8, (1 - t) * 0.9 + 0.45 * nz(p, 4.5, seed + 1)) * (0.75 if kind != 'rusty' else 1.0)
        r = max(r, sstep(0.35, 0.7, nz(p, 3.0, seed + 2)) * 0.6)
        if kind == 'rust':
            r *= 0.35                                              # the rust material is rust already
        c = _mix(base, RUST_T, r * 0.85)
        return (c[0] * g, c[1] * g, c[2] * g)
    return fn


def wear(o, kind='paint', seed=None):
    """Applies the object's modifiers and writes the 'tint' colour attribute (per vertex)."""
    K.apply_mods(o)
    me = o.data
    if seed is None:
        seed = (hash(o.name) % 997) / 97.0
    vs = [gpos(o, v.co) for v in me.vertices]
    if not vs:
        return o
    lo = Vector((min(p.x for p in vs), min(p.y for p in vs), min(p.z for p in vs)))
    hi = Vector((max(p.x for p in vs), max(p.y for p in vs), max(p.z for p in vs)))
    fn = wear_fn(kind, seed, lo, hi)
    ca = me.color_attributes.get('tint') or me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT')
    nm = o.matrix_world.to_3x3()
    for v, p in zip(me.vertices, vs):
        n = nm @ v.normal
        c = fn(p, Vector((n.x, n.z, -n.y)))
        ca.data[v.index].color = (c[0], c[1], c[2], 1.0)
    return o


def W(o, kind='paint', seed=None):
    return wear(o, kind, seed)


def J(objs, name, default='frame'):
    """Join (pdkit_upper.join) after making sure every piece carries a tint (missing -> default)."""
    objs = [o for o in objs if o]
    for o in objs:
        if not o.data.color_attributes.get('tint'):
            wear(o, default)
    if DBG:
        import re as _re
        acc = {}
        for o in objs:
            K.apply_mods(o)
            key = _re.sub(r'[.]\d+$', '', o.name)
            acc[key] = acc.get(key, 0) + sum(len(p.vertices) - 2 for p in o.data.polygons)
        print('JOIN', name, sorted(acc.items(), key=lambda kv: -kv[1])[:40], sum(acc.values()))
    return ujoin(objs, name)


# ------------------------------------------------------------------ 2D polygon clipping (fold lines)
def _side(p, a, d):
    return d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])


def clip(poly, a, d, keep=1):
    out = []
    n = len(poly)
    for i in range(n):
        P = poly[i]; Q = poly[(i + 1) % n]
        sp = _side(P, a, d) * keep; sq = _side(Q, a, d) * keep
        if sp >= 0:
            out.append(P)
        if (sp >= 0) != (sq >= 0):
            t = sp / (sp - sq)
            out.append((P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t))
    return out


def area2(poly):
    s = 0.0
    for i in range(len(poly)):
        a = poly[i]; b = poly[(i + 1) % len(poly)]
        s += a[0] * b[1] - b[0] * a[1]
    return s / 2


def sheet(name, outline, S, thick=0.012, material='armor', folds=(), cuts=1, out=None, bev=0.0035):
    """Steel sheet: 2D outline (u, v) -> surface S(u, v) (game point); folds = [(a, d)] lines in (u, v)
    along which the outline is split (crease edges). out = game direction the visible face should
    face (the solidify grows away from it). Returns the object (modifiers pending)."""
    if area2(outline) < 0:
        outline = outline[::-1]
    pieces = [list(outline)]
    for (a, d) in folds:
        nxt = []
        for pc in pieces:
            for k in (1, -1):
                q = clip(pc, a, d, k)
                if len(q) >= 3 and abs(area2(q)) > 1e-6:
                    nxt.append(q)
        pieces = nxt
    bm = bmesh.new()
    vmap = {}

    def vv(p):
        key = (round(p[0], 5), round(p[1], 5))
        if key not in vmap:
            vmap[key] = bm.verts.new((p[0], p[1], 0.0))
        return vmap[key]
    for pc in pieces:
        vs = []
        for p in pc:
            v = vv(p)
            if not vs or vs[-1] is not v:
                vs.append(v)
        if len(vs) > 1 and vs[0] is vs[-1]:
            vs.pop()
        if len(set(vs)) >= 3:
            try:
                bm.faces.new(vs)
            except ValueError:
                pass
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        v.co = G(*S(v.co.x, v.co.y))
    bm.normal_update()
    o = K.from_bmesh(name, bm, None, material)
    me = o.data
    if out is not None:
        ov = G(*out)
        s = sum((p.normal.dot(ov) * p.area for p in me.polygons), 0.0)
        if s < 0:
            me.flip_normals()
    for p in me.polygons:
        p.use_smooth = True
    m = o.modifiers.new('solid', 'SOLIDIFY')
    m.thickness = thick
    m.offset = -1
    m.use_even_offset = True
    if bev:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bev
        b.segments = 1
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(50)
        b.harden_normals = False
    return o


# surfaces --------------------------------------------------------------
def plane_front(z0, ax=0.0, ay=0.0, fold=None, bulge=0.0, cx=0.0, cy=0.0, rx=0.3, ry=0.3):
    """Front-facing sheet: (u, v) = game (x, y); z = z0 + ax (x - cx) + ay (y - cy) + bulge dome
    + fold: list of (a, d, k): beyond the line (left side) z drops by k * distance."""
    def S(u, v):
        z = z0 + ax * (u - cx) + ay * (v - cy)
        if bulge:
            z += bulge * max(0.0, 1 - ((u - cx) / rx) ** 2 - ((v - cy) / ry) ** 2)
        for (a, d, k) in (fold or ()):
            dl = math.hypot(*d)
            s = _side((u, v), a, d) / dl
            if s > 0:
                z -= k * s
        return (u, v, z)
    return S


def plane_side(x0, sx=1, az=0.0, ay=0.0, cz=0.0, cy=0.0, fold=None):
    """Side-facing sheet on the robot's flank: (u, v) = game (z, y); x = x0 outward."""
    def S(u, v):
        x = x0 + sx * (az * (u - cz) + ay * (v - cy))
        for (a, d, k) in (fold or ()):
            dl = math.hypot(*d)
            s = _side((u, v), a, d) / dl
            if s > 0:
                x -= sx * k * s
        return (x, v, u)
    return S


def plane_top(y0, az=0.0, ax=0.0, cz=0.0, cx=0.0):
    """Top-facing sheet: (u, v) = game (x, z)."""
    def S(u, v):
        return (u, y0 + az * (v - cz) + ax * (u - cx), v)
    return S


def cyl_surf(c, R, axis='y', a0=0.0):
    """Cylinder about a game axis through c; u = arc length (m) around it from angle a0, v = along the
    axis. axis 'y': angle from +Z toward +X; 'z': angle from +X toward +Y; 'x': angle from +Y toward +Z."""
    def S(u, v):
        a = a0 + u / R
        if axis == 'y':
            return (c[0] + R * math.sin(a), c[1] + v, c[2] + R * math.cos(a))
        if axis == 'z':
            return (c[0] + R * math.cos(a), c[1] + R * math.sin(a), c[2] + v)
        return (c[0] + v, c[1] + R * math.cos(a), c[2] + R * math.sin(a))
    return S


def xform_surf(S, R=None, T=(0, 0, 0)):
    """Rotate (game Euler XYZ, radians) about the origin then translate a surface function."""
    if R is None:
        R = (0, 0, 0)
    m = (Matrix.Rotation(R[2], 3, 'Z') @ Matrix.Rotation(R[1], 3, 'Y') @ Matrix.Rotation(R[0], 3, 'X'))

    def S2(u, v):
        p = m @ Vector(S(u, v))
        return (p.x + T[0], p.y + T[1], p.z + T[2])
    return S2


def lathe(name, prof, seg=24, at=(0, 0, 0), axis='z', material='frame', bev=0.004, arc=None):
    """pdkit_upper.lathe with a single-segment bevel (half the bevel triangles)."""
    o = _lathe(name, prof, max(12 if seg >= 14 else 6, int(round(seg * LOD))), at, axis, material, bev, arc)
    for m in o.modifiers:
        if m.type == 'BEVEL':
            m.segments = 1
    return o


LOD = 0.62  # global radial-segment scale (budget: <= 25k tris per assembled robot)


def cylAB(name, A, B, r, material='frame', seg=12, r2=None, bev=0.004):
    return _cylAB(name, A, B, r, material, max(5, int(round(seg * LOD))), r2, bev)


def prism(name, prof, depth, plane, at, material='frame', rot=(0, 0, 0), bev=0.005, seg=1):
    return _prism(name, prof, depth, plane, at, material, rot, bev, 1)


def boxr(name, size, at, material='frame', rot=(0, 0, 0), bev=0.006, seg=1):
    return _boxr(name, size, at, material, rot, bev, 1)


def tube(name, pts, r, material='frame', res=3, sides=6):
    return _tube(name, pts, r, material, min(res, 3), sides)


def cylpatch(name, c, R, axis, Lp, Rp, thick, material, nu=4, nv=8, offf=None, bev=0.004):
    """Thick shell patch on a cylinder (pdkit_upper.patch). (s, t) = (angle, along the axis);
    axis 'y': angle from +Z toward +X; 'z': from +X toward +Y; 'x': from +Y toward +Z."""
    def P(s, t, off):
        r = R + off
        if axis == 'y':
            return (c[0] + r * math.sin(s), c[1] + t, c[2] + r * math.cos(s))
        if axis == 'z':
            return (c[0] + r * math.cos(s), c[1] + r * math.sin(s), c[2] + t)
        return (c[0] + t, c[1] + r * math.cos(s), c[2] + r * math.sin(s))
    return patch(name, P, Lp, Rp, 0.0, thick, material, nu, nv, ks=R, kt=1.0, offf=offf, bev=bev)


# ------------------------------------------------------------------ swept bars
def _catmull_path(pts, n):
    P = [V3(p) for p in pts]
    if len(P) < 3 or n <= 1:
        return P
    out = []
    for i in range(len(P) - 1):
        p0 = P[max(i - 1, 0)]; p1 = P[i]; p2 = P[i + 1]; p3 = P[min(i + 2, len(P) - 1)]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    out.append(P[-1])
    return out


def sweep(name, pts, a, b, material='frame', up=(0, 1, 0), smooth=4, closed=False, twist=0.0):
    """Rectangular section (a across, b along `up`-ish) swept along game points (catmull smoothed)."""
    path = _catmull_path(pts, smooth)
    if closed:
        path = path[:-1]
    n = len(path)
    upv = V3(up)
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(path):
        if closed:
            T = (path[(i + 1) % n] - path[i - 1])
        else:
            T = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
        T.normalize()
        S = T.cross(upv)
        if S.length < 1e-5:
            S = T.cross(Vector((1, 0, 0)))
        S.normalize()
        N = S.cross(T).normalized()
        if twist:
            ang = twist * i / max(1, n - 1)
            S, N = S * math.cos(ang) + N * math.sin(ang), N * math.cos(ang) - S * math.sin(ang)
        ring = []
        for (sa, sb) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = p + S * (sa * a / 2) + N * (sb * b / 2)
            ring.append(bm.verts.new(G(q.x, q.y, q.z)))
        rings.append(ring)
    cnt = n if closed else n - 1
    for i in range(cnt):
        A = rings[i]; B = rings[(i + 1) % n]
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new((A[k], A[j], B[j], B[k]))
    if not closed:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, None, material)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# ------------------------------------------------------------------ gears, rams, rivets
def _basis(axis):
    """Unit vectors (u, v, w) in game space: w = the axis."""
    if axis == 'x':
        return Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
    if axis == 'y':
        return Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))
    return Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def gear(name, r, teeth, th, at, axis='x', material='rod', hole=0.0, tooth=0.022, phase=0.0):
    """Spur gear (outer radius r incl. teeth) on a game axis through `at` (from at - th/2 to at + th/2)."""
    u, v, w = _basis(axis)
    teeth = max(6, int(round(teeth * 0.8)))
    prof = []
    ri = r - tooth
    for i in range(teeth):
        a0 = phase + 2 * PI * i / teeth
        da = 2 * PI / teeth
        for (f, rr) in ((0.0, ri), (0.22, r), (0.55, r), (0.77, ri)):
            prof.append((math.cos(a0 + f * da) * rr, math.sin(a0 + f * da) * rr))
    bm = bmesh.new()
    c = V3(at)
    top = [bm.verts.new(G(*(c + u * x + v * y + w * (th / 2)))) for (x, y) in prof]
    bot = [bm.verts.new(G(*(c + u * x + v * y - w * (th / 2)))) for (x, y) in prof]
    n = len(prof)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bm.faces.new(top)
    bm.faces.new(bot[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, None, material)
    return o


def lug(name, at, d, r=0.022, L=0.05, material='frame'):
    """Clevis eye: a short pin cylinder across direction d at `at`."""
    d = V3(d).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 0.3:
        side = d.cross(Vector((1, 0, 0)))
    side.normalize()
    a = V3(at)
    return cylAB(name, tuple(a - side * L / 2), tuple(a + side * L / 2), r, material, 6, bev=0)


def ram(name, A, B, r, body='frame', rod='rod', split=0.55, lugs=True):
    """Hydraulic ram A -> B: barrel, gland, polished rod, clevis eyes."""
    a = V3(A); b = V3(B)
    m = a.lerp(b, split)
    d = (b - a).normalized()
    parts = [cylAB(name + '_b', tuple(a + d * 0.02), tuple(m), r, body, 8),
             cylAB(name + '_g', tuple(m - d * 0.01), tuple(m + d * 0.025), r * 1.18, body, 8, bev=0),
             cylAB(name + '_r', tuple(m), tuple(b - d * 0.015), r * 0.5, rod, 6, bev=0)]
    if lugs:
        parts += [lug(name + '_la', tuple(a), d, r * 0.85, r * 2.6, body)]
    wear(parts[0], 'frame'); wear(parts[1], 'steel'); wear(parts[2], 'chrome')
    for p in parts[3:]:
        wear(p, 'frame')
    return parts


def rivet(name, at, nrm, r=0.012, material='armor'):
    n = V3(nrm).normalized()
    a = V3(at)
    return cylAB(name, tuple(a - n * 0.004), tuple(a + n * r * 0.6), r, material, 6, r2=r * 0.55, bev=0)


def hose(name, pts, r, material='frame', kind='hose', sides=5, res=3):
    o = tube(name, pts, r, material, res, sides)
    return wear(o, kind)


# ------------------------------------------------------------------ UVs + export
def uv_box(o, scale=0.45):
    """Box-projected UVs (1 unit = `scale` m) so the game's tiling wear texture lands on the mesh."""
    me = o.data
    if not me.polygons:
        return
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uvl = me.uv_layers.active.data
    mw = o.matrix_world
    nm = mw.to_3x3()
    for p in me.polygons:
        n = nm @ p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            w = mw @ me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                uv = (w.y, w.z)
            elif ax == 1:
                uv = (w.x, w.z)
            else:
                uv = (w.x, w.y)
            uvl[li].uv = (uv[0] / scale, uv[1] / scale)


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.get('pd_cutter')]


def finish_kit(kit, ao_floor=0.44, samples=32, distance=0.07):
    """autosharp -> tint defaults -> UVs -> AO bake -> COLOR_0 = AO x tint -> save .blend + GLB."""
    for o in list(bpy.context.scene.objects):
        if o.get('pd_cutter'):
            o.hide_render = True
    for o in meshes():
        autosharp(o, 30)
        if not o.data.color_attributes.get('tint'):
            wear(o, 'frame')
        uv_box(o)
    for o in list(bpy.context.scene.objects):
        if o.get('pd_cutter'):
            bpy.data.objects.remove(o, do_unlink=True)
    K.bake_ao(distance=distance, samples=samples, floor=0.0)
    for o in meshes():
        me = o.data
        ao = me.color_attributes['ao']
        tn = me.color_attributes['tint']
        for i, d in enumerate(ao.data):
            raw = clamp(d.color[0])
            a = ao_floor + (1 - ao_floor) * raw ** 0.75
            t = tn.data[i].color
            d.color = (a * t[0], a * t[1], a * t[2], 1.0)
        me.color_attributes.remove(tn)
        me.color_attributes.active_color = me.color_attributes['ao']
    os.makedirs(K.OUT_GLB, exist_ok=True)
    os.makedirs(K.OUT_BLEND, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(K.OUT_BLEND, kit + '.blend'))
    path = os.path.join(K.OUT_GLB, kit + '.glb')
    kw = dict(filepath=path, export_format='GLB', export_extras=True, export_yup=True, export_apply=True,
              export_texcoords=True, export_normals=True, export_materials='EXPORT', export_cameras=False,
              export_lights=False, use_selection=False)
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    ms = meshes()
    tris = sum(len(p.vertices) - 2 for o in ms for p in o.data.polygons)
    print('PD_EXPORT', kit, path, os.path.getsize(path), 'bytes', tris, 'tris', len(ms), 'meshes')


def seg_stats(seg):
    """(tris, meshes) of a segment's mesh descendants."""
    t = 0; n = 0
    for o in seg.children_recursive:
        if o.type == 'MESH':
            n += 1
            t += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return t, n
