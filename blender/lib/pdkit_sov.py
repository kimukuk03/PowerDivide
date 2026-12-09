"""
POWER DIVIDE Phase 10A - sovereign modelling helpers (Agent S; used by blender/models/sovereign.py).

Parametric surface panels in GAME coordinates (pdkit.G): every armour piece is a grid over a
parameter domain (s, t) in [0, 1]^2 mapped through a surface function, so panel outlines can be
curved on all four sides (seams follow anatomy instead of a phi / y rectangle). Panels get real
thickness (solidify), machined edges (angle-limited bevel, harden normals) and smooth shading.
"""
import bpy, bmesh, math
from mathutils import Vector
import pdkit as K
from pdkit import G

PI = math.pi

def lerp(a, b, t): return a + (b - a) * t
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def g(x, s): return math.exp(-(x * x) / (s * s))
def sstep(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)

def ctab(tab, x):
    """Catmull-Rom interpolation of a sorted [(x, v)] table (smooth profiles)."""
    if x <= tab[0][0]: return tab[0][1]
    if x >= tab[-1][0]: return tab[-1][1]
    for i in range(len(tab) - 1):
        x0, v0 = tab[i]; x1, v1 = tab[i + 1]
        if x0 <= x <= x1:
            t = (x - x0) / (x1 - x0)
            vm = tab[i - 1][1] if i > 0 else v0 - (v1 - v0)
            vp = tab[i + 2][1] if i + 2 < len(tab) else v1 + (v1 - v0)
            t2, t3 = t * t, t * t * t
            return 0.5 * ((2 * v0) + (-vm + v1) * t + (2 * vm - 5 * v0 + 4 * v1 - vp) * t2 + (-vm + 3 * v0 - 3 * v1 + vp) * t3)
    return tab[-1][1]

def V3(p): return Vector(p)

# panel / blob resolution multiplier (stage 2 triangle budget); direct grid() calls are not scaled
RES = 1.0
def rs(n): return max(1, int(round(n * RES))) if n > 1 else n

# ------------------------------------------------------------------ grid surfaces
def grid(name, fn, nu, nv, material, parent=None, center=None, wrap_u=False, out=None):
    """Open (or u-wrapped) grid surface: fn(s, t) -> game (x, y, z). Faces are oriented away from
    `center(p)` (a game point, default the segment axis) so solidify offset -1 goes inward."""
    bm = bmesh.new()
    cols = nu if wrap_u else nu + 1
    vs = [[bm.verts.new(G(*fn(i / nu, j / nv))) for i in range(cols)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            i1 = (i + 1) % cols
            try:
                bm.faces.new((vs[j][i], vs[j][i1], vs[j + 1][i1], vs[j + 1][i]))
            except ValueError:
                pass
    bm.normal_update()
    # orient outward
    score = 0.0
    for f in bm.faces:
        c = f.calc_center_median()
        gc = (c.x, c.z, -c.y)
        ref = center(gc) if center else (0.0, gc[1], 0.0)
        d = c - G(*ref)
        if out is not None:
            d = G(*out)
        score += f.normal.dot(d)
    if score < 0:
        for f in bm.faces: f.normal_flip()
    o = K.from_bmesh(name, bm, parent, material)
    return o

def finish_panel(o, th=0.012, bev=0.0028, seg=1, rim_only=True, smooth=True, angle=30):
    if th:
        m = o.modifiers.new('solid', 'SOLIDIFY')
        m.thickness = th
        m.offset = -1
        m.use_even_offset = True
        m.use_rim_only = rim_only
    if bev:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bev
        b.segments = seg
        b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(angle)
        b.profile = 0.5
        b.harden_normals = False
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o

def panel(name, S, pa, pb, ya, yb, nu, nv, dr, th, material, parent=None, bev=0.0028, center=None, rim_only=True, warp=None):
    """Surface panel on S(phi, y, dr): t runs along y, s along phi.
    pa(t), pb(t): phi bounds; ya(phi), yb(phi): curved lower / upper edges.
    warp(phi, y, s, t) -> extra dr (rolled edges, ridges)."""
    def fn(s, t):
        phi = lerp(pa(t), pb(t), s)
        y = lerp(ya(phi), yb(phi), t)
        d = dr + (warp(phi, y, s, t) if warp else 0.0)
        return S(phi, y, d)
    o = grid(name, fn, rs(nu), rs(nv), material, parent, center)
    return finish_panel(o, th, bev, rim_only=rim_only)

def const(v): return lambda *_: v

def strip(name, pts_fn, n, w_fn, th, normal_fn, material, parent=None, bev=0.0):
    """Ribbon along pts_fn(t) (game points), half-width w_fn(t) along side = tangent x normal."""
    bm = bmesh.new()
    rows = []
    for i in range(n + 1):
        t = i / n
        p = Vector(pts_fn(t))
        p2 = Vector(pts_fn(min(1, t + 1e-3))); p1 = Vector(pts_fn(max(0, t - 1e-3)))
        tan = (p2 - p1).normalized()
        nr = Vector(normal_fn(t)).normalized()
        sd = tan.cross(nr).normalized()
        w = w_fn(t)
        rows.append([bm.verts.new(G(*(p + sd * w * a + nr * th * b))) for a, b in ((-1, 0), (1, 0), (1, 1), (-1, 1))])
    for a, b in zip(rows, rows[1:]):
        for k in range(4):
            k1 = (k + 1) % 4
            bm.faces.new((a[k], a[k1], b[k1], b[k]))
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, parent, material)
    for p in o.data.polygons: p.use_smooth = True
    if bev:
        b = o.modifiers.new('bevel', 'BEVEL'); b.width = bev; b.segments = 1; b.limit_method = 'ANGLE'
    return o

def revolve(name, prof, axis_pt, axis='y', seg=24, material='frame', parent=None, arc=(0.0, 2 * PI), bev=0.0, smooth=True):
    """Lathe of profile [(r, h)] around a game axis through axis_pt."""
    a0, a1 = arc
    full = abs(a1 - a0 - 2 * PI) < 1e-6
    n = seg
    def fn(s, t):
        idx = t * (len(prof) - 1)
        i = min(int(idx), len(prof) - 2); f = idx - i
        r = lerp(prof[i][0], prof[i + 1][0], f); h = lerp(prof[i][1], prof[i + 1][1], f)
        a = lerp(a0, a1, s)
        c, sn = math.cos(a) * r, math.sin(a) * r
        x0, y0, z0 = axis_pt
        if axis == 'y': return (x0 + sn, y0 + h, z0 + c)
        if axis == 'x': return (x0 + h, y0 + c, z0 + sn)
        return (x0 + sn, y0 + c, z0 + h)
    bm = bmesh.new()
    cols = n if full else n + 1
    nv = len(prof) - 1
    vs = [[bm.verts.new(G(*fn(i / n, j / nv))) for i in range(cols)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(n):
            i1 = (i + 1) % cols
            if i1 == 0 and not full: continue
            try: bm.faces.new((vs[j][i], vs[j][i1], vs[j + 1][i1], vs[j + 1][i]))
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = K.from_bmesh(name, bm, parent, material)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    if bev:
        b = o.modifiers.new('bevel', 'BEVEL'); b.width = bev; b.segments = 2; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40)
    return o

# ------------------------------------------------------------------ preview helpers
def render_views(kit, center, size, views, res=720, prefix=None):
    """Extra workbench close-ups (game-space centre / view dirs)."""
    import os
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.cavity_type = 'BOTH'; sh.show_shadows = True
    sh.show_specular_highlight = True
    sc.render.resolution_x = res; sc.render.resolution_y = res
    cd = bpy.data.cameras.new('pcx'); cd.type = 'ORTHO'; cd.ortho_scale = size
    cam = bpy.data.objects.new('pcx', cd); sc.collection.objects.link(cam); sc.camera = cam
    ctr = G(*center)
    for name, d in views.items():
        dv = G(*d).normalized()
        cam.location = ctr + dv * 4
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(K.OUT_PREV, f'{prefix or kit}_{name}.png')
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)

# ------------------------------------------------------------------ shaped panels
def loop_interp(pts, u):
    """Periodic Catmull-Rom through pts [(a, b)] at u in [0, 1)."""
    n = len(pts)
    f = (u % 1.0) * n
    i = int(f); t = f - i
    p0, p1, p2, p3 = pts[(i - 1) % n], pts[i % n], pts[(i + 1) % n], pts[(i + 2) % n]
    t2, t3 = t * t, t * t * t
    return tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in range(2))

def blob(name, S2, c, outline, n, dr, th, material, parent=None, warp=None, bev=0.0028, center=None, out=None, rim_only=True):
    """Panel with a free outline on a surface S2(p, q, dr): `c` = (p, q) centre, `outline` = closed
    list of (p, q) boundary points (star-shaped around c, counter-clockwise or not). A square grid is
    mapped onto the disc (no pole) and stretched to the outline. warp(rho, u) -> extra dr
    (rho 0 centre .. 1 edge, u loop parameter) for domes and rolled edges."""
    cp, cq = c
    rel = [(p - cp, q - cq) for p, q in outline]
    def fn(s, t):
        x, y = s * 2 - 1, t * 2 - 1
        u_ = x * math.sqrt(max(0.0, 1 - y * y / 2)); v_ = y * math.sqrt(max(0.0, 1 - x * x / 2))
        rho = min(1.0, math.hypot(u_, v_))
        ang = math.atan2(v_, u_)
        u = (ang / (2 * PI)) % 1.0
        bp, bq = loop_interp(rel, u)
        d = dr + (warp(rho, u) if warp else 0.0)
        return S2(cp + bp * rho, cq + bq * rho, d)
    o = grid(name, fn, rs(n), rs(n), material, parent, center, out=out)
    return finish_panel(o, th, bev, rim_only=rim_only)

def ring_outline(rp, rq, n=12, shape=None):
    """Elliptic outline helper: shape(ang) -> (kp, kq) multipliers."""
    pts = []
    for i in range(n):
        a = 2 * PI * i / n
        kp, kq = shape(a) if shape else (1.0, 1.0)
        pts.append((math.cos(a) * rp * kp, math.sin(a) * rq * kq))
    return pts

def stats():
    rows = []
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or o.get('pd_cutter'): continue
        dg = bpy.context.evaluated_depsgraph_get()
        me = o.evaluated_get(dg).to_mesh()
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        rows.append((tris, o.name, o.parent.name if o.parent else '-'))
    rows.sort(reverse=True)
    print('PD_STATS total', sum(r[0] for r in rows), 'objects', len(rows))
    for r in rows[:40]: print('PD_STATS', r)

def join_all(objs, name=None):
    """pdkit.join replacement: apply every object's modifiers FIRST, then select and join
    (pdkit.join's apply_mods deselects the objects selected before it)."""
    objs = [o for o in objs if o]
    for o in objs: K.apply_mods(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = objs[0]
    if name: o.name = name
    return o

def blob_rim(name, S2, c, outline, u0, u1, rho0, rho1, n, dr, th, material, parent=None, center=None, out=None):
    """Strip that follows a blob outline between loop params u0..u1 (rho0..rho1 of the radius):
    gold piping / rolled edges exactly on the panel border."""
    cp, cq = c
    rel = [(p - cp, q - cq) for p, q in outline]
    def fn(s, t):
        bp, bq = loop_interp(rel, lerp(u0, u1, s))
        rho = lerp(rho0, rho1, t)
        return S2(cp + bp * rho, cq + bq * rho, dr)
    o = grid(name, fn, rs(n), 1, material, parent, center, out=out)
    return finish_panel(o, th, 0.0)

def smooth_all(angle=42):
    """Apply modifiers, shade smooth and split normals only at real creases (rims, machined edges).
    (A weighted-normal modifier facets smooth organic shells like the face.)"""
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH' or o.get('pd_cutter'): continue
        K.apply_mods(o)
        me = o.data
        for p in me.polygons: p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(angle))
        except Exception as ex:
            print('sharp_from_angle failed', o.name, ex)

# ------------------------------------------------------------------ stage 2: limbs, soft organic shells
def limb(tab, bump=None, back=1.0):
    """Limb surface along the game Y axis through the segment origin: tab = [(y, rx, rz)] sorted by y;
    phi 0 = +Z (front), +pi/2 = +X. bump(phi, y) -> extra radius (muscle masses); back scales the
    depth behind (cos(phi) < 0: calves, glutes)."""
    TX = [(y, a) for y, a, b in tab]
    TZ = [(y, b) for y, a, b in tab]
    def S(phi, y, dr=0.0):
        bx = bump(phi, y) if bump else 0.0
        rx = ctab(TX, y) + dr + bx
        rz = ctab(TZ, y) + dr + bx
        c = math.cos(phi)
        if c < 0:
            rz *= back
        return (math.sin(phi) * rx, y, c * rz)
    return S

def ring(name, S, y0, y1, nu, dr, th, material, parent=None, bev=0.0):
    """Full band around a limb surface between y0(phi) and y1(phi) (gold cuffs / light rings)."""
    f0 = y0 if callable(y0) else const(y0)
    f1 = y1 if callable(y1) else const(y1)
    return panel(name, S, const(-PI), const(PI), f0, f1, nu, 1, dr, th, material, parent, bev=bev)

def lens_hub(name, at, r, w, axis='x', seg=20, material='frame', parent=None):
    """Lenticular joint hub (domed both sides, waisted rim): a sculpted joint instead of a cylinder."""
    prof = [(0.001, -w), (r * 0.55, -w * 0.97), (r * 0.84, -w * 0.82), (r * 0.98, -w * 0.5), (r, -w * 0.18),
            (r * 0.93, 0.0), (r, w * 0.18), (r * 0.98, w * 0.5), (r * 0.84, w * 0.82), (r * 0.55, w * 0.97), (0.001, w)]
    return revolve(name, prof, at, axis=axis, seg=seg, material=material, parent=parent)

def mark_soft(o):
    """Organic shell: smooth_all keeps it fully smooth (no sharp splits on its interior)."""
    o['pd_soft'] = True
    return o

def smooth_all2(angle=42, soft_angle=75):
    """smooth_all with per-object softness: pd_soft objects only split at near-right-angle rims."""
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH' or o.get('pd_cutter'): continue
        K.apply_mods(o)
        me = o.data
        for p in me.polygons: p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(soft_angle if o.get('pd_soft') else angle))
        except Exception as ex:
            print('sharp_from_angle failed', o.name, ex)

def smooth_ao(objs, iters=3, lift=0.0):
    """Laplacian blur of the baked AO colour on organic meshes (no vertex blotches), optional lift."""
    for o in objs:
        me = o.data
        ca = me.color_attributes.get('ao')
        if not ca: continue
        n = len(me.vertices)
        nb = [[] for _ in range(n)]
        for e in me.edges:
            a, b = e.vertices
            nb[a].append(b); nb[b].append(a)
        v = [ca.data[i].color[0] for i in range(n)]
        for _ in range(iters):
            v = [(v[i] * 2 + sum(v[j] for j in nb[i])) / (2 + len(nb[i])) if nb[i] else v[i] for i in range(n)]
        for i in range(n):
            x = v[i] + (1 - v[i]) * lift
            ca.data[i].color = (x, x, x, 1.0)
