"""
POWER DIVIDE Phase 10A - Blender modelling kit (main agent owns this file; see MODEL_PIPELINE.md).

Model scripts (blender/models/<kit>.py) import this module, build their segments in GAME coordinates
with G(x, y, z) (1 unit = 1 m, +Y up, +Z robot forward, +X robot LEFT) and call finish(kit) which
bakes ambient occlusion into vertex colours, saves the editable .blend (blender/source/<kit>.blend),
exports src/assets/models/<kit>.glb and renders preview sheets (blender/preview/<kit>_*.png).

Run:  node blender/build.mjs <kit>      (or: blender -b --factory-startup -P blender/models/<kit>.py)

Conventions (the runtime in src/robot/hybrid/glb.ts depends on them):
- SEGMENTS: top-level empties named like the rig node they attach to (torso, head, armU, armF, hand,
  pelvis, thigh, shin, foot ... free names, the model's TS module decides). A segment's origin = the
  rig node origin (torso = waist, head = neck joint, armU = shoulder joint, armF = elbow, thigh = hip
  joint, shin = knee, foot = ankle). Children are positioned in that space.
- PLATES: plate(obj, id, zone, region, order): one detachable armour piece. Its object origin is the
  spin / weld pivot (set_origin()). Tag ids must match the procedural model's ids where the gameplay
  relies on them (core guards guard.L / guard.R, chest.L / chest.R ...).
- NODES: node(name, at): named empties (eyes, sockets, muzzle ...) -> SegResult.nodes.
- MATERIALS: mat('<palette key>') only (armor, armor2, frame, inner, rod, trim, paint, eye, glow,
  lamp, rubber, rust, hazard, part, part2, accent, energy, gold, cloth, cloth2, core). Colours here
  are preview-only; the game assigns the robot's own palette (tier finish + donor paint).
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_GLB = os.path.join(ROOT, 'src', 'assets', 'models')
OUT_BLEND = os.path.join(ROOT, 'blender', 'source')
OUT_PREV = os.path.join(ROOT, 'blender', 'preview')

# ------------------------------------------------------------------ coordinates
def G(x, y, z):
    """Game (x left, y up, z forward) -> Blender (x, -z, y); the glTF +Y-up export maps it back."""
    return Vector((x, -z, y))

def GR(rx=0.0, ry=0.0, rz=0.0):
    """Game Euler (radians about game X, Y, Z; Three.js 'XYZ' order) as a Blender matrix."""
    # game X = blender X, game Y = blender Z, game Z = blender -Y
    return Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Z') @ Matrix.Rotation(-rz, 4, 'Y')

# ------------------------------------------------------------------ scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0
    return sc

PREVIEW_COL = {
    'armor': (0.86, 0.88, 0.9), 'armor2': (0.66, 0.69, 0.73), 'rust': (0.45, 0.25, 0.14), 'frame': (0.3, 0.31, 0.33),
    'inner': (0.12, 0.12, 0.13), 'rod': (0.8, 0.82, 0.84), 'trim': (0.55, 0.57, 0.6), 'paint': (0.75, 0.2, 0.15),
    'eye': (0.3, 1.0, 0.7), 'glow': (0.3, 0.9, 1.0), 'lamp': (1.0, 0.95, 0.75), 'rubber': (0.08, 0.08, 0.08),
    'hazard': (0.9, 0.7, 0.1), 'part': (0.6, 0.6, 0.62), 'part2': (0.45, 0.45, 0.47), 'accent': (0.8, 0.5, 0.15),
    'energy': (1.0, 0.4, 0.2), 'gold': (0.85, 0.68, 0.3), 'cloth': (0.35, 0.12, 0.14), 'cloth2': (0.25, 0.2, 0.16),
    'core': (0.3, 0.9, 1.0),
}

def mat(key, preview=None):
    """Material by palette key (the NAME is the contract)."""
    m = bpy.data.materials.get(key)
    if m is None:
        m = bpy.data.materials.new(key)
        c = preview or PREVIEW_COL.get(key, (0.6, 0.6, 0.6))
        m.diffuse_color = (*c, 1.0)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*c, 1.0)
            bsdf.inputs['Roughness'].default_value = 0.5
            if key in ('eye', 'glow', 'lamp', 'energy', 'core'):
                bsdf.inputs['Emission Color'].default_value = (*c, 1.0)
                bsdf.inputs['Emission Strength'].default_value = 2.0
    return m

def segment(name):
    """Top-level empty = one rig segment (origin = the rig node's origin)."""
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(e)
    return e

def node(name, at, parent):
    """Named anchor (pd_node) at game position `at` (segment space)."""
    e = bpy.data.objects.new('N_' + name, None)
    e.empty_display_size = 0.03
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    e.location = G(*at)
    e['pd_node'] = name
    return e

def plate(obj, id, zone, region='torso', order=0):
    obj['pd_tag'] = id
    obj['pd_zone'] = zone
    obj['pd_region'] = region
    obj['pd_order'] = int(order)
    return obj

# ------------------------------------------------------------------ mesh building
def _link(name, me, parent=None, material=None):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if material is not None:
        o.data.materials.append(mat(material) if isinstance(material, str) else material)
    if parent is not None:
        o.parent = parent
    return o

def from_bmesh(name, bm, parent=None, material=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me, parent, material)

def box(name, size, at=(0, 0, 0), material='armor', parent=None, rot=(0, 0, 0)):
    """Box of game size (w along X, h along Y, d along Z) centred at game `at`."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    w, h, d = size
    bmesh.ops.scale(bm, vec=Vector((w, d, h)), verts=bm.verts)
    o = from_bmesh(name, bm, parent, material)
    o.matrix_world = Matrix.Translation(G(*at)) @ GR(*rot)
    return o

def cyl(name, r, length, at=(0, 0, 0), axis='y', material='frame', parent=None, seg=16, r2=None, rot=(0, 0, 0)):
    """Cylinder along a GAME axis ('x' | 'y' | 'z'); r2 = other end radius (cone)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=length)
    o = from_bmesh(name, bm, parent, material)
    base = {'y': Matrix.Identity(4), 'x': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'z': Matrix.Rotation(math.pi / 2, 4, 'X')}[axis]
    o.matrix_world = Matrix.Translation(G(*at)) @ GR(*rot) @ base
    return o

def sphere(name, r, at=(0, 0, 0), material='frame', parent=None, scale=(1, 1, 1), seg=24, rings=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    o = from_bmesh(name, bm, parent, material)
    o.matrix_world = Matrix.Translation(G(*at))
    o.scale = (scale[0], scale[2], scale[1])
    return o

def extrude(name, profile, depth, plane='xy', at=(0, 0, 0), material='armor', parent=None, rot=(0, 0, 0)):
    """Closed 2D profile (list of (u, v) in metres) extruded by `depth`, centred on the plane.
    plane 'xy' = front profile (u = game x, v = game y, extruded along game z), 'zy' = side profile
    (u = game z, v = game y, along game x), 'xz' = top profile (u = x, v = z, along y)."""
    bm = bmesh.new()
    verts = []
    for (u, v) in profile:
        if plane == 'xy': p = G(u, v, -depth / 2)
        elif plane == 'zy': p = G(-depth / 2, v, u)
        else: p = G(u, -depth / 2, v)
        verts.append(bm.verts.new(p))
    f = bm.faces.new(verts)
    n = {'xy': G(0, 0, depth), 'zy': G(depth, 0, 0), 'xz': G(0, depth, 0)}[plane]
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    moved = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=n, verts=moved)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = from_bmesh(name, bm, parent, material)
    o.matrix_world = Matrix.Translation(G(*at)) @ GR(*rot)
    return o

def loft(name, rings, material='armor', parent=None, cap=True):
    """Surface through rings of game points (each ring = list of (x, y, z), same count); closed rings."""
    bm = bmesh.new()
    vr = [[bm.verts.new(G(*p)) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vr, vr[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(vr[0][::-1])
        bm.faces.new(vr[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, parent, material)

def grid_surface(name, fn, nu, nv, thickness=0.012, material='armor', parent=None):
    """Thick shell from a parametric surface fn(u, v) -> game (x, y, z), u, v in [0, 1]."""
    bm = bmesh.new()
    vs = [[bm.verts.new(G(*fn(i / nu, j / nv))) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    o = from_bmesh(name, bm, parent, material)
    if thickness:
        m = o.modifiers.new('solid', 'SOLIDIFY')
        m.thickness = thickness
        m.offset = -1
    return o

# ------------------------------------------------------------------ modifiers
def bevel(o, width=0.008, segments=2, angle=35, profile=0.6, harden=True):
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.profile = profile
    m.harden_normals = harden
    return o

def subsurf(o, levels=1):
    m = o.modifiers.new('sub', 'SUBSURF')
    m.levels = levels
    m.render_levels = levels
    return o

def mirror_x(o):
    """Mirror across the game X = 0 plane (robot symmetry)."""
    m = o.modifiers.new('mirror', 'MIRROR')
    m.use_axis[0] = True
    return o

def solidify(o, t=0.01):
    m = o.modifiers.new('solid', 'SOLIDIFY')
    m.thickness = t
    m.offset = -1
    return o

def cut(o, cutter, op='DIFFERENCE'):
    """Boolean with `cutter` (the cutter object is deleted on finish)."""
    m = o.modifiers.new('bool', 'BOOLEAN')
    m.object = cutter
    m.operation = op
    m.solver = 'EXACT'
    cutter.display_type = 'WIRE'
    cutter['pd_cutter'] = True
    cutter.hide_render = True
    return o

def smooth(o, angle=40):
    """Smooth shading with sharp edges kept (shade auto smooth)."""
    me = o.data
    for p in me.polygons: p.use_smooth = True
    try:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
        o.select_set(False)
    except Exception:
        pass
    return o

def weighted(o):
    m = o.modifiers.new('wn', 'WEIGHTED_NORMAL')
    m.keep_sharp = True
    return o

def set_origin(o, at):
    """Move the object's origin (pivot) to game point `at` (world space) without moving its mesh."""
    w = G(*at)
    inv = o.matrix_world.inverted()
    local = inv @ w
    o.data.transform(Matrix.Translation(-local))
    o.matrix_world = o.matrix_world @ Matrix.Translation(local)
    return o

def join(objs, name=None):
    """Join meshes into the first one (same object = one draw call per material).
    Modifiers are applied on every object FIRST (apply_mods changes the selection), then all are joined."""
    objs = [o for o in objs if o]
    for o in objs:
        apply_mods(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = objs[0]
    if name: o.name = name
    return o

def apply_mods(o):
    if o.type != 'MESH' or not o.modifiers: return
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    for m in list(o.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as ex:
            print('modifier apply failed', o.name, m.name, ex)
            o.modifiers.remove(m)
    o.select_set(False)

def parent_keep(o, parent):
    w = o.matrix_world.copy()
    o.parent = parent
    o.matrix_world = w
    return o

# ------------------------------------------------------------------ finish: AO bake, save, export, preview
def _meshes():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.get('pd_cutter')]

def bake_ao(distance=0.06, samples=128, floor=0.5):
    """Ambient occlusion baked into a point colour attribute on every mesh (exported as COLOR_0)."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    if sc.world is None:
        sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = distance
    sc.render.bake.target = 'VERTEX_COLORS'
    for o in _meshes():
        me = o.data
        if not me.color_attributes.get('ao'):
            me.color_attributes.new('ao', 'BYTE_COLOR', 'POINT')
        me.color_attributes.active_color = me.color_attributes['ao']
    bpy.ops.object.select_all(action='DESELECT')
    ms = _meshes()
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    bpy.ops.object.bake(type='AO')
    # lift the floor so AO only darkens real cavities (never pitch black)
    for o in ms:
        ca = o.data.color_attributes['ao']
        for d in ca.data:
            v = d.color[0]
            v = floor + (1 - floor) * v
            d.color = (v, v, v, 1.0)

def finish(kit, ao=True, preview=True, views=None):
    for o in list(bpy.context.scene.objects):
        if o.get('pd_cutter'):
            pass
    for o in _meshes():
        apply_mods(o)
    for o in list(bpy.context.scene.objects):
        if o.get('pd_cutter'):
            bpy.data.objects.remove(o, do_unlink=True)
    if ao:
        bake_ao()
    os.makedirs(OUT_GLB, exist_ok=True)
    os.makedirs(OUT_BLEND, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_BLEND, kit + '.blend'))
    path = os.path.join(OUT_GLB, kit + '.glb')
    kw = dict(filepath=path, export_format='GLB', export_extras=True, export_yup=True, export_apply=True,
              export_texcoords=False, export_normals=True, export_materials='EXPORT', export_cameras=False,
              export_lights=False, use_selection=False)
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    tris = sum(len(p.vertices) - 2 for o in _meshes() for p in o.data.polygons)
    print('PD_EXPORT', kit, path, os.path.getsize(path), 'bytes', tris, 'tris', len(_meshes()), 'meshes')
    if preview:
        render_preview(kit, views)

def render_preview(kit, views=None, res=640):
    """Workbench renders (front / side / back / 3-4 / game 45 deg) for checking shape without a browser."""
    os.makedirs(OUT_PREV, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.cavity_type = 'BOTH'
    sh.show_shadows = True
    try:
        sh.show_object_outline = False
    except Exception:
        pass
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = False
    ms = _meshes()
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in ms:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    ctr = (lo + hi) / 2
    size = max((hi - lo).length, 0.5)
    cam_data = bpy.data.cameras.new('pc')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = size * 0.9
    cam = bpy.data.objects.new('pc', cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # game-space view directions (camera position relative to target)
    V = views or {'front': (0, 0.0, 1), 'side': (1, 0.0, 0), 'back': (0, 0.0, -1), 'q34': (0.7, 0.35, 0.7), 'game45': (0.0, 1.0, 1.0)}
    for name, d in V.items():
        dv = G(*d).normalized()
        cam.location = ctr + dv * size * 3
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(OUT_PREV, f'{kit}_{name}.png')
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
