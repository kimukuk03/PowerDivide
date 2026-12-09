"""
POWER DIVIDE Phase 10A - helpers for curved, layered armour (upper-city guard kit; owner: agent U).

Everything is in GAME coordinates (see pdkit.G). The core idea: a plate is a THICK SHELL patch cut out
of a smooth parametric surface (the torso's superellipse body, an ellipsoid helmet, a shoulder cap).
Its outline is given by two edge polylines in the surface's (s, t) parameter space, so plates can have
angular outlines while following the body's curvature. Layers = the same surface at larger offsets, so
plates overlap / interlock coherently. Shells are closed manifolds (outer face, inner face, rims), which
makes bevels (harden normals) and boolean cuts robust.
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix
import pdkit as K
from pdkit import G


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def sstep(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def gauss(x):
    return math.exp(-x * x)


def catmull(rows, y):
    """Catmull-Rom interpolation of a table [(y, v1, v2, ...)] at y (smooth body sections)."""
    n = len(rows)
    if y <= rows[0][0]:
        return rows[0][1:]
    if y >= rows[-1][0]:
        return rows[-1][1:]
    i = 0
    while rows[i + 1][0] < y:
        i += 1
    p0 = rows[max(i - 1, 0)]; p1 = rows[i]; p2 = rows[i + 1]; p3 = rows[min(i + 2, n - 1)]
    t = (y - p1[0]) / (p2[0] - p1[0])
    out = []
    for k in range(1, len(p1)):
        a, b, c, d = p0[k], p1[k], p2[k], p3[k]
        out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t))
    return out


def resample(poly, t, ks=1.0, kt=1.0):
    """Point at fraction t (by arc length, metric scaled by ks / kt) along a polyline of (s, t) pairs."""
    if len(poly) == 1:
        return poly[0]
    L = [0.0]
    for a, b in zip(poly, poly[1:]):
        L.append(L[-1] + math.hypot((b[0] - a[0]) * ks, (b[1] - a[1]) * kt))
    x = t * L[-1]
    for i in range(len(poly) - 1):
        if x <= L[i + 1] or i == len(poly) - 2:
            seg = L[i + 1] - L[i]
            f = 0.0 if seg <= 1e-9 else (x - L[i]) / seg
            return (lerp(poly[i][0], poly[i + 1][0], f), lerp(poly[i][1], poly[i + 1][1], f))


def bevel(o, width=0.005, segments=1, angle=40):
    """Angle-limited bevel WITHOUT harden normals (autosharp() sets the final smoothing)."""
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    return o


def autosharp(o, deg=28):
    """Smooth shading with sharp edges where faces meet above `deg` (crisp creases and bevels,
    smooth curved shells). Call after the modifiers are applied."""
    if o.type != 'MESH':
        return
    K.apply_mods(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    lim = math.radians(deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) != 2 or e.calc_face_angle(0.0) > lim:
            e.smooth = False
    bm.to_mesh(o.data)
    bm.free()


# ------------------------------------------------------------------ thick shells
def shell(name, pt, nu, nv, material, smooth=True):
    """Closed thick shell: pt(u, v, d) -> game point; d = 0 outer face, 1 inner face."""
    bm = bmesh.new()
    O = [[bm.verts.new(G(*pt(i / nu, j / nv, 0.0))) for i in range(nu + 1)] for j in range(nv + 1)]
    I = [[bm.verts.new(G(*pt(i / nu, j / nv, 1.0))) for i in range(nu + 1)] for j in range(nv + 1)]
    F = bm.faces.new
    for j in range(nv):
        for i in range(nu):
            F((O[j][i], O[j][i + 1], O[j + 1][i + 1], O[j + 1][i]))
            F((I[j][i], I[j + 1][i], I[j + 1][i + 1], I[j][i + 1]))
    for i in range(nu):
        F((O[0][i], I[0][i], I[0][i + 1], O[0][i + 1]))
        F((O[nv][i + 1], I[nv][i + 1], I[nv][i], O[nv][i]))
    for j in range(nv):
        F((O[j + 1][0], I[j + 1][0], I[j][0], O[j][0]))
        F((O[j][nu], I[j][nu], I[j + 1][nu], O[j + 1][nu]))
    # bevel only the OUTER face's border (the visible edge highlight); the inner border stays sharp
    # (halves the bevel cost: the inner face is never seen)
    bw = bm.edges.layers.float.new('bevel_weight_edge')
    outer = set()
    for j in range(nv + 1):
        for i in range(nu + 1):
            if j in (0, nv) or i in (0, nu):
                outer.add(O[j][i])
    for e in bm.edges:
        a, b = e.verts
        if a in outer and b in outer:
            e[bw] = 1.0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, None, material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def patch(name, P, Lp, Rp, off, thick, material, nu=10, nv=8, ks=1.0, kt=1.0, offf=None, bev=0.005, bseg=1):
    """Plate patch on surface P(s, t, off). Lp / Rp = edge polylines of (s, t) listed in the same
    direction (v = 0 -> 1); u interpolates across. off = (off at v=0, off at v=1) or a number;
    offf(u, v) adds a per-point offset (ridges, flares)."""
    o0, o1 = (off, off) if isinstance(off, (int, float)) else off

    def pt(u, v, d):
        s0, t0 = resample(Lp, v, ks, kt)
        s1, t1 = resample(Rp, v, ks, kt)
        s, t = lerp(s0, s1, u), lerp(t0, t1, u)
        of = lerp(o0, o1, v) + (offf(u, v) if offf else 0.0)
        return P(s, t, of - d * thick)
    o = shell(name, pt, nu, nv, material)
    if bev:
        m = bevel(o, bev, bseg, 40).modifiers[-1]
        m.limit_method = 'WEIGHT'
    return o


def mirror_pts(pts):
    return [(-s, t) for (s, t) in pts]


# ------------------------------------------------------------------ solids
def finish_solid(o, bev=0.006, seg=2, angle=40, smooth=True):
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if bev:
        bevel(o, bev, seg, angle)
    return o


def lathe(name, prof, seg=24, at=(0, 0, 0), axis='z', material='frame', bev=0.004, arc=None):
    """Solid of revolution of a CLOSED profile [(r, h)] about a game axis through `at`."""
    bm = bmesh.new()
    rings = []
    full = arc is None
    a0, a1 = (0.0, 2 * math.pi) if full else arc
    cnt = seg if full else seg + 1
    for k in range(cnt):
        a = a0 + (a1 - a0) * k / seg
        ring = []
        for (r, h) in prof:
            c, s = r * math.cos(a), r * math.sin(a)
            if axis == 'z': p = (c, s, h)
            elif axis == 'y': p = (s, h, c)
            else: p = (h, c, s)
            ring.append(bm.verts.new(G(at[0] + p[0], at[1] + p[1], at[2] + p[2])))
        rings.append(ring)
    n = len(prof)
    for k in range(seg):
        A = rings[k]; B = rings[(k + 1) % cnt]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((A[i], A[j], B[j], B[i]))
    if not full:
        for R in (rings[0], rings[-1]):
            bm.faces.new(R)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, None, material)
    return finish_solid(o, bev)


def _orient(A, B):
    a = G(*A); b = G(*B)
    d = b - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return a, b, d.length, q


def cylAB(name, A, B, r, material='frame', seg=12, r2=None, bev=0.004):
    """Cylinder (cone) between game points A and B."""
    a, b, L, q = _orient(A, B)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=L)
    o = K.from_bmesh(name, bm, None, material)
    o.matrix_world = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4()
    K.apply_mods(o)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.select_set(False)
    return finish_solid(o, bev, 1, 55)


def boxr(name, size, at, material='frame', rot=(0, 0, 0), bev=0.006, seg=2):
    o = K.box(name, size, at, material, None, rot)
    bake_xform(o)
    return finish_solid(o, bev, seg)


def bake_xform(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.select_set(False)
    return o


def prism(name, prof, depth, plane, at, material='frame', rot=(0, 0, 0), bev=0.005, seg=2):
    o = K.extrude(name, prof, depth, plane, at, material, None, rot)
    bake_xform(o)
    return finish_solid(o, bev, seg, smooth=False)


def tube(name, pts, r, material='frame', res=6, sides=6):
    """Smooth tube through game points (cable / conduit / hose)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = G(*p)
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    cu.bevel_depth = r
    cu.bevel_resolution = max(0, sides // 2 - 2)
    cu.resolution_u = res
    cu.use_fill_caps = True
    co = bpy.data.objects.new(name + '_c', cu)
    bpy.context.scene.collection.objects.link(co)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(co.evaluated_get(dg))
    bpy.data.objects.remove(co, do_unlink=True)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.clear()
    o.data.materials.append(K.mat(material))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def ram(name, A, B, r, body='frame', rod='rod', split=0.55, seg=8):
    """Hydraulic ram: barrel (body) from A, polished rod to B, eye lugs at both ends."""
    a = Vector(A); b = Vector(B)
    m = a.lerp(b, split)
    parts = [cylAB(name + '_b', tuple(a), tuple(m), r, body, seg),
             cylAB(name + '_g', tuple(m), tuple(m.lerp(b, 0.08)), r * 1.12, 'trim', seg, bev=0),
             cylAB(name + '_r', tuple(m), tuple(b), r * 0.5, rod, 6, bev=0)]
    return parts


def join(objs, name):
    """Join meshes into one object (pdkit.join deselects while applying modifiers, so only the last
    object was joined: apply everything first, then select all and join)."""
    objs = [o for o in objs if o]
    for o in objs:
        K.apply_mods(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = objs[0]
    o.name = name
    return o


def parent_local(o, seg):
    """Parent keeping the object's current world transform as its LOCAL transform (seg at origin)."""
    w = o.matrix_world.copy()
    o.parent = seg
    o.matrix_parent_inverse = Matrix.Identity(4)
    o.matrix_basis = w
    return o


# ------------------------------------------------------------------ close-up previews (after export)
def closeup(kit, keep, views, tag, res=900, pad=1.0):
    """Workbench renders framing only the objects in `keep` (others hidden from render).
    views: {name: game-space direction from target to camera}."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.cavity_type = 'BOTH'
    sh.show_shadows = True
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    keepset = set(o.name for o in keep)
    hidden = []
    for o in sc.objects:
        if o.type == 'MESH' and o.name not in keepset and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in keep:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    ctr = (lo + hi) / 2
    size = max((hi - lo).length, 0.3)
    cd = bpy.data.cameras.new('pcu')
    cd.type = 'ORTHO'
    cd.ortho_scale = size * 0.78 * pad
    cam = bpy.data.objects.new('pcu', cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    out = os.path.join(K.OUT_PREV, 'closeup')
    os.makedirs(out, exist_ok=True)
    for name, d in views.items():
        dv = G(*d).normalized()
        cam.location = ctr + dv * size * 3
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{kit}_{tag}_{name}.png')
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    for o in hidden:
        o.hide_render = False


def sellP(c, r, e=0.8):
    """Superellipsoid (e < 1 = boxier) with the pole on +Z (face): s = polar angle from the face
    axis, t = roll around it (0 = up, + = toward +X)."""
    def pw(v):
        return math.copysign(abs(v) ** e, v)

    def P(s, t, off):
        ux, uy, uz = math.sin(s) * math.sin(t), math.sin(s) * math.cos(t), math.cos(s)
        return (c[0] + (r[0] + off) * pw(ux), c[1] + (r[1] + off) * pw(uy), c[2] + (r[2] + off) * pw(uz))
    return P


# ------------------------------------------------------------------ stage 2: limbs, mirroring, material folding
def limbP(rows, n=2.6):
    """Tapered superelliptic tube around a bone that runs along -Y: rows [(y, rx, rz, cx, cz)] (Catmull-Rom
    in y). s = angle around the bone (0 = front +Z, + = toward +X), t = y. n > 2 = boxier section."""
    e = 2.0 / n

    def P(s, t, off):
        rx, rz, cx, cz = catmull(rows, t)
        sn, cs = math.sin(s), math.cos(s)
        x = math.copysign(abs(sn) ** e, sn)
        z = math.copysign(abs(cs) ** e, cs)
        return (cx + (rx + off) * x, t, cz + (rz + off) * z)
    return P


def mirror_seg(segL, nameR, rename):
    """Right-hand copy of a left-hand segment (mirrored across game X = 0 in segment space, normals
    flipped: no negative scale in the GLB). rename(str) maps names / tag ids / regions L -> R."""
    segR = K.segment(nameR)
    S = Matrix.Scale(-1, 4, Vector((1, 0, 0)))
    for o in list(segL.children):
        if o.type != 'MESH':
            continue
        K.apply_mods(o)
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        B = o.matrix_basis.copy()
        c.data.transform(B)
        c.data.transform(S)
        bm = bmesh.new()
        bm.from_mesh(c.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(c.data)
        bm.free()
        p = S @ B.to_translation()
        c.data.transform(Matrix.Translation(-p))
        c.parent = segR
        c.matrix_parent_inverse = Matrix.Identity(4)
        c.matrix_basis = Matrix.Translation(p)
        c.name = rename(o.name)
        for key in ('pd_tag', 'pd_region'):
            if key in o:
                c[key] = rename(o[key])
    return segR


# Material folding (draw calls): a mesh keeps ONE material (its base palette key) and the other tones
# become a per-vertex factor multiplied into the baked AO (COLOR_0). Factors are LINEAR colour ratios
# against the upper-tier palette (armor2 silver / armor white ~0.56, graphite inlay ~0.09, inner ~0.11).
FOLD_PLATE = {'armor2': 0.56, 'rust': 0.09, 'frame': 0.12, 'inner': 0.05, 'trim': 0.3, 'rod': 0.5}
FOLD_FRAME = {'inner': 0.13, 'trim': 1.0, 'rod': 1.0, 'rubber': 0.1}
FOLD_FRAME_TRIM = {'inner': 0.13, 'rubber': 0.1}  # torso frame keeps its silver 'trim' (rod folds into it)
NEVER = {'eye', 'glow', 'core', 'lamp', 'energy', 'gold', 'paint'}


def fold(o, base, table, extra=None):
    """Collapse the materials of mesh `o` onto `base` (+ `extra` kept keys) with per-vertex tint factors
    (attribute pd_tint, applied after the AO bake by apply_tint)."""
    if o.type != 'MESH':
        return
    K.apply_mods(o)
    me = o.data
    names = [m.name.split('.')[0] if m else 'frame' for m in me.materials]
    keep = [base] + [k for k in (extra or []) if k in names and k != base]
    slot_of = {}
    for i, n in enumerate(names):
        if n in keep:
            slot_of[i] = keep.index(n)
        elif n in NEVER:
            keep.append(n)
            slot_of[i] = len(keep) - 1
        else:
            slot_of[i] = 0
    tint = [1.0] * len(me.vertices)
    new_idx = []
    for p in me.polygons:
        n = names[p.material_index] if p.material_index < len(names) else base
        f = 1.0 if n in keep else table.get(n, 1.0)
        if f != 1.0:
            for v in p.vertices:
                tint[v] = min(tint[v], f)
        new_idx.append(slot_of.get(p.material_index, 0))
    me.materials.clear()
    for k in keep:
        me.materials.append(K.mat(k))
    # (materials.clear() resets the polygon indices: assign them afterwards)
    for p, i in zip(me.polygons, new_idx):
        p.material_index = i
    a = me.attributes.get('pd_tint') or me.attributes.new('pd_tint', 'FLOAT', 'POINT')
    for i, d in enumerate(a.data):
        d.value = tint[i]


def apply_tint(o):
    """Multiply the baked AO colour by pd_tint and drop the helper attribute (never exported)."""
    me = o.data
    a = me.attributes.get('pd_tint')
    ca = me.color_attributes.get('ao')
    if a is None or ca is None:
        return
    vals = [d.value for d in a.data]
    for i, d in enumerate(ca.data):
        f = vals[i]
        c = d.color
        d.color = (c[0] * f, c[1] * f, c[2] * f, 1.0)
    me.attributes.remove(me.attributes['pd_tint'])
