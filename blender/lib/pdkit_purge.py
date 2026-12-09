"""
POWER DIVIDE Phase 10A - helpers for the Purge Captain kit (owner: agent P). Game coordinates (pdkit.G).

Builds on pdkit_upper (thick shell patches, lathe, rams, tubes, close-up renders). Additions:
- tone(o, f): darkens a part inside a joined mesh (vertex group 'tone', multiplied into the baked AO
  vertex colour after the bake). Under-layers and recessed sub-plates read as a second steel tone
  without a second material (one draw call per material per plate: the boss mesh budget).
- slab(): chamfered hard-surface prism (profile extruded, wide 1-segment chamfer + small round).
- hood(): superellipse "hood" surface for the pauldrons / gorget (boxy military curvature).
- mkplate() / mkframe(): join + pivot + tag + parent under a segment.
- bolts(), holes(), weld(): hex bolt heads, bullet holes, weld beads.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix
import pdkit as K
from pdkit import G
from pdkit_upper import (lathe, cylAB, ram, boxr, prism, tube, join, parent_local, patch, bake_xform, finish_solid,
                         bevel, autosharp, closeup, lerp, clamp, sstep, gauss)

PI = math.pi


def tone(o, f):
    """Multiply a tint into every vertex of `o` (f = scalar or (r, g, b), each <= 1). Stored in vertex
    groups tone_r / tone_g / tone_b (they survive join); applied to the baked AO colour."""
    if isinstance(o, (list, tuple)):
        for x in o:
            tone(x, f)
        return o
    if not isinstance(f, (tuple, list)):
        f = (f, f, f)
    K.apply_mods(o)
    idx = [v.index for v in o.data.vertices]
    for ch, val in zip('rgb', f):
        vg = o.vertex_groups.get('tone_' + ch)
        if vg is None:
            vg = o.vertex_groups.new(name='tone_' + ch)
            vg.add(idx, max(0.0, min(1.0, val)), 'REPLACE')
        else:
            gi = vg.index
            for v in o.data.vertices:
                w = 1.0
                for gr in v.groups:
                    if gr.group == gi:
                        w = gr.weight
                vg.add([v.index], max(0.0, min(1.0, w * val)), 'REPLACE')
    return o


def consolidate(objs, rules):
    """Draw-call budget: re-map single-material parts to a base palette material + a vertex tint.
    rules = {material: (new material, tint)}."""
    if not rules:
        return objs
    for o in objs:
        if o is None or o.type != 'MESH' or len(o.data.materials) != 1:
            continue
        m = o.data.materials[0].name
        if m in rules:
            nm, t = rules[m]
            o.data.materials[0] = K.mat(nm)
            if t is not None and t != 1.0:
                tone(o, t)
    return objs


def apply_tone_and_ao(lo=0.42, floor=0.64, gamma=0.8):
    """After bake_ao: remap AO (short-range contact shadow) and multiply the tint groups."""
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or o.get('pd_cutter'):
            continue
        me = o.data
        ca = me.color_attributes.get('ao')
        if not ca:
            continue
        gis = {}
        for ch in 'rgb':
            vg = o.vertex_groups.get('tone_' + ch)
            if vg:
                gis[vg.index] = 'rgb'.index(ch)
        tw = {}
        if gis:
            for v in me.vertices:
                t = [1.0, 1.0, 1.0]
                hit = False
                for gr in v.groups:
                    if gr.group in gis:
                        t[gis[gr.group]] = gr.weight
                        hit = True
                if hit:
                    tw[v.index] = t
        for i, d in enumerate(ca.data):
            raw = min(1.0, max(0.0, (d.color[0] - lo) / (1 - lo)))
            v = floor + (1 - floor) * raw ** gamma
            t = tw.get(i)
            d.color = (v * t[0], v * t[1], v * t[2], 1.0) if t else (v, v, v, 1.0)
        for ch in 'rgb':
            vg = o.vertex_groups.get('tone_' + ch)
            if vg:
                o.vertex_groups.remove(vg)


def slab(name, prof, depth, plane, at, material='armor', rot=(0, 0, 0), ch=0.018, rnd=0.0):
    """Hard-surface plate: closed profile extruded by depth with a wide flat chamfer on every edge
    (the military 'cast / rolled armour' read) and optional small round."""
    o = K.extrude(name, prof, depth, plane, at, material, None, rot)
    bake_xform(o)
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = ch
    m.segments = 1 if not rnd else 2
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(30)
    m.profile = 0.5 if not rnd else 0.7
    m.harden_normals = False
    return o


def cbox(name, size, at, material='armor', rot=(0, 0, 0), ch=0.015, seg=1):
    """Chamfered box."""
    o = K.box(name, size, at, material, None, rot)
    bake_xform(o)
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = ch
    m.segments = seg
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(30)
    m.harden_normals = False
    return o


def pw(v, e):
    return math.copysign(abs(v) ** e, v)


def hood(c, a, b, n=3.0, sx=1, taper=None, zc=0.0):
    """Superellipse cylinder along game Z through c: s = angle from straight up (+ = toward sx side),
    t = game z. taper(t) scales the section (sculpted front / back ends)."""
    e = 2.0 / n

    def P(s, t, off):
        k = taper(t) if taper else 1.0
        return (c[0] + sx * (a * k + off) * pw(math.sin(s), e), c[1] + (b * k + off) * pw(math.cos(s), e), t + zc)
    return P


def rect(P, s0, s1, t0, t1, off, thick, material, nu=8, nv=6, ks=0.4, kt=1.0, offf=None, bev=0.006, cut=0.0):
    """Rectangular (s, t) patch; cut = corner chamfer (fraction of t span) on the t1 end."""
    if cut:
        L = [(s0, t0), (s0, t1 - cut)]
        R = [(s1, t0), (s1, t1)]
    else:
        L = [(s0, t0), (s0, t1)]
        R = [(s1, t0), (s1, t1)]
    return patch(name_seq('rect'), P, L, R, off, thick, material, nu, nv, ks=ks, kt=kt, offf=offf, bev=bev)


_seq = [0]


def name_seq(p):
    _seq[0] += 1
    return '%s%d' % (p, _seq[0])


def bolts(pts, normal, r=0.022, material='trim', h=0.018):
    """Hex bolt heads at game points, axis = normal (game vector)."""
    out = []
    n = Vector(normal).normalized()
    for p in pts:
        a = Vector(p)
        b = a + n * h
        out.append(cylAB(name_seq('bolt'), tuple(a - n * 0.004), tuple(b), r, material, 6, bev=0))
    return out


def holes(pts, normal, r=0.02, material='inner'):
    """Bullet holes: short dark plugs slightly proud of the surface."""
    out = []
    n = Vector(normal).normalized()
    for p in pts:
        a = Vector(p)
        out.append(cylAB(name_seq('hole'), tuple(a - n * 0.01), tuple(a + n * 0.006), r, material, 6, bev=0))
    return out


def weld(pts, r=0.011, material='trim'):
    return tube(name_seq('weld'), pts, r, material, 4, 4)


def mkplate(seg, parts, pid, zone, region, order, pivot, rules=None):
    consolidate(parts, rules)
    o = join(parts, pid)
    K.set_origin(o, pivot)
    K.plate(o, pid, zone, region, order)
    parent_local(o, seg)
    return o


def mkframe(seg, parts, name, rules=None):
    consolidate(parts, rules)
    o = join(parts, name)
    parent_local(o, seg)
    return o


def octo(name, r, length, at, axis='y', material='frame', bev=0.006, r2=None, rot=(0, 0, 0)):
    o = K.cyl(name, r, length, at, axis, material, None, 8, r2, rot)
    bake_xform(o)
    return finish_solid(o, bev, 1, 30, smooth=False)


def disc(name, r, length, at, axis='y', material='frame', seg=16, bev=0.004, r2=None):
    o = K.cyl(name, r, length, at, axis, material, None, seg, r2)
    bake_xform(o)
    return finish_solid(o, bev, 1, 40)


def ring(name, r0, r1, h, at, axis='y', material='trim', seg=16):
    return lathe(name, [(r0, -h / 2), (r1, -h / 2), (r1, h / 2), (r0, h / 2)], seg, at, axis, material, bev=0)


def tris_of(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    n = 0
    for o in objs:
        if o.type != 'MESH':
            continue
        me = o.evaluated_get(dg).to_mesh()
        n += sum(len(p.vertices) - 2 for p in me.polygons)
    return n


def box_uv(o, size=0.45):
    """Box-projected UVs in metres (1 UV unit = `size` m): the palette's tileable wear / grime map
    (and the hazard stripes) land on the GLB meshes at a physical scale, like the procedural parts."""
    if o.type != 'MESH':
        return
    bm = bmesh.new()
    bm.from_mesh(o.data)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            co = l.vert.co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            l[uv].uv = (u / size, v / size)
    bm.to_mesh(o.data)
    bm.free()


def export_kit(kit):
    """pdkit.finish without the bake / preview, exporting UVs (box_uv) as TEXCOORD_0."""
    import os
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and not o.get('pd_cutter'):
            K.apply_mods(o)
    for o in list(bpy.context.scene.objects):
        if o.get('pd_cutter'):
            bpy.data.objects.remove(o, do_unlink=True)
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
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    tris = sum(len(p.vertices) - 2 for o in ms for p in o.data.polygons)
    print('PD_EXPORT', kit, path, os.path.getsize(path), 'bytes', tris, 'tris', len(ms), 'meshes')
