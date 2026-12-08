import * as THREE from 'three';
import { orientInSpace, type ToolCtx, type ToolModel, type ToolUpdate } from '../../contract';
import type { ToolSpec } from '../tools';
import { Palette, V, bbox, cyl, part, sph, torus, type Bucket } from '../bodyKit';
import { addMat, lathe, ribbon } from './sov_kit';

/**
 * Royal-guard emitters (Agent B). Salvageable: they are built with the normal arm frame and the
 * donor's palette (ctx.look), so they read right on a lower-tier player robot too (court white body
 * = def.visual.color, accent = def.visual.accent).
 * Convention (tools.ts): origin = wrist joint, the tool extends along -Y, front +Z.
 *  guard_lance  forearm-length beam emitter: tapered barrel, side vanes, three focus rings (energy),
 *               crystal lens with a halo = fx.lens (laser.ts scales it while the beam ramps), muzzle.
 *  guard_bolt   compact caster: rounded housing, twin prongs, a floating bolt orb between them = fx.orb,
 *               muzzle at the orb; prongs kick on fire (kickTool clock / sinceStrike).
 *  guard_aegis  energy shield: small kite emitter plate + translucent field (fx.field). The whole
 *               assembly is oriented in robot space like the riot shield (rest along the forearm,
 *               raised squarely in front); fx.plate = a node on the field's outer face (block sparks).
 *               The field grows / brightens with u.raise.
 */

const ZERO = new THREE.Vector3();
const palFor = (ctx: ToolCtx) => new Palette(ctx.look, { part: ctx.def.visual.color, accent: ctx.def.visual.accent });
const keyOf = (name: string, pal: Palette, side: number) => `royal:${name}:${pal.tk}:${side}`;
const seg = (parent: THREE.Object3D, pal: Palette, key: string, recipe: (b: Bucket) => void, at = ZERO) => part(parent, pal, key, at, recipe);

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

function sinceKick(obj: THREE.Object3D, u: ToolUpdate) {
  const k = obj.userData.kickAt as number | undefined;
  const own = k === undefined ? 9 : (performance.now() - k) / 1000;
  return Math.min(own, u.sinceStrike);
}
const recoil = (since: number, dur: number) => (since >= dur ? 0 : (1 - since / dur) ** 2);

/** Tier mark: lower = a scorched band (salvaged), mid = hazard ring, upper = thin gold line. */
function tierBand(b: Bucket, pal: Palette, r: number, y: number) {
  if (pal.tk === 'u') b.add('gold', torus(r, 0.005, 4, 18), 0, y, 0, Math.PI / 2, 0, 0, false);
  else if (pal.tk === 'm') b.add('hazard', cyl(r, r, 0.03, 14), 0, y, 0, 0, 0, 0, false);
  else b.add('rust', cyl(r, r * 1.02, 0.035, 9), 0, y, 0, 0, 0.3, 0, false);
}

// ------------------------------------------------------------------ lance
function lance(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  seg(g, pal, keyOf('lance', pal, s), (b) => {
    b.add('frame', cyl(0.085, 0.09, 0.06, 14), 0, -0.02, 0);
    // tapered barrel (court white) + silver core sleeve
    b.add('part', lathe([[0.03, -0.5], [0.042, -0.44], [0.07, -0.26], [0.085, -0.12], [0.08, -0.05]], 16), 0, 0, 0);
    b.add('trim', lathe([[0.034, -0.56], [0.036, -0.5], [0.044, -0.47]], 12), 0, 0, 0);
    // side vanes (swept, both sides)
    for (const sx of [1, -1]) {
      b.add('part2', ribbon([V(sx * 0.07, -0.08, -0.01), V(sx * 0.105, -0.2, -0.02), V(sx * 0.07, -0.38, -0.01), V(sx * 0.04, -0.46, 0)], (t) => 0.05 * (1 - 0.6 * t), 0.012, V(0, 0, 1), 12), 0, 0, 0);
      b.add('energy', ribbon([V(sx * 0.082, -0.1, -0.01), V(sx * 0.11, -0.2, -0.02), V(sx * 0.08, -0.34, -0.01)], () => 0.008, 0.014, V(0, 0, 1), 8), 0, 0, 0);
    }
    // three focus rings
    for (let i = 0; i < 3; i++) b.add('energy', torus(0.07 - i * 0.012, 0.008, 6, 18), 0, -0.2 - i * 0.09, 0, Math.PI / 2, 0, 0, false);
    // front sight ridge
    b.add('trim', ribbon([V(0, -0.06, 0.085), V(0, -0.25, 0.075), V(0, -0.42, 0.045)], () => 0.014, 0.012, V(0, 0, 1), 8), 0, 0, 0);
    tierBand(b, pal, 0.083, -0.09);
  });
  const lens = new THREE.Group();
  lens.position.set(0, -0.6, 0);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), new THREE.MeshBasicMaterial({ color: new THREE.Color(ctx.def.visual.accent).lerp(new THREE.Color(0xffffff), 0.5) }));
  crystal.scale.set(1, 1.7, 1);
  const halo = new THREE.Mesh(sph(0.08, 12, 8), addMat(ctx.def.visual.accent, 0.45));
  halo.name = 'halo';
  lens.add(crystal, halo);
  g.add(lens);
  const muzzle = node(g, 0, -0.66, 0);
  return { object: g, muzzle, tip: muzzle, glow: [pal.get('energy')], fx: { lens } };
}

// ------------------------------------------------------------------ bolt caster
function bolt(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const k = keyOf('bolt', pal, s);
  seg(g, pal, k, (b) => {
    b.add('frame', cyl(0.08, 0.085, 0.05, 14), 0, -0.02, 0);
    b.add('part', sph(1, 16, 10), 0, -0.13, 0, 0, 0, 0, true, 0.095, 0.13, 0.1);
    b.add('part2', bbox(0.05, 0.16, 0.13, 0.02), s * 0.09, -0.13, 0);
    b.add('energy', torus(0.07, 0.008, 6, 18), 0, -0.2, 0, Math.PI / 2, 0, 0, false);
    tierBand(b, pal, 0.094, -0.08);
  });
  const prongs = seg(g, pal, k + ':prongs', (b) => {
    for (const sx of [1, -1]) {
      b.add('part', ribbon([V(sx * 0.05, -0.2, 0), V(sx * 0.075, -0.3, 0), V(sx * 0.05, -0.42, 0)], (t) => 0.04 * (1 - 0.5 * t), 0.03, V(0, 0, 1), 10), 0, 0, 0);
      b.add('trim', sph(0.016, 8, 6), sx * 0.05, -0.425, 0);
    }
  });
  const orb = new THREE.Group();
  orb.position.set(0, -0.34, 0);
  orb.add(new THREE.Mesh(sph(0.032, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })));
  orb.add(new THREE.Mesh(sph(0.06, 12, 8), addMat(ctx.def.visual.accent, 0.5)));
  g.add(orb);
  const muzzle = node(g, 0, -0.44, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('energy')], fx: { orb },
    update(u) {
      const r = recoil(sinceKick(g, u), 0.12);
      prongs.position.y = 0.04 * r;
      orb.scale.setScalar(1 - 0.5 * r + 0.06 * Math.sin(performance.now() * 0.012));
    },
  };
}

// ------------------------------------------------------------------ aegis (energy shield)
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler();
const _hand = new THREE.Vector3();
const _pr = new THREE.Vector3();
const _pa = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

/** Robot-space plate driver (same behaviour as the riot shield in tools.ts). */
function plateDriver(drv: THREE.Object3D, anchor: THREE.Vector3, restOff: THREE.Vector3, tilt: number, raisedOff: THREE.Vector3, raisedX: number, centre: number) {
  const st = { upper: null as THREE.Object3D | null, raise: 0, side: 1 as 1 | -1 };
  const qRest = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const base = drv.updateMatrixWorld.bind(drv);
  drv.updateMatrixWorld = (force?: boolean) => {
    const parent = drv.parent;
    const upper = st.upper;
    if (upper && parent) {
      const k = THREE.MathUtils.clamp(st.raise, 0, 1);
      const sm = k * k * (3 - 2 * k);
      const side = st.side;
      qRest.setFromEuler(_e.set(0, 0, side * tilt)).multiply(_qa.setFromEuler(_e.set(0, side * Math.PI / 2, 0)));
      q.slerpQuaternions(qRest, IDENTITY, sm);
      orientInSpace(drv, upper, q);
      _hand.copy(anchor);
      parent.localToWorld(_hand);
      upper.worldToLocal(_hand);
      _pr.set(restOff.x * side, restOff.y, restOff.z).add(_hand);
      _pa.set(raisedOff.x * side, raisedOff.y, raisedOff.z).add(_hand);
      _pa.x = THREE.MathUtils.lerp(_pa.x, side * raisedX, centre);
      _pr.lerp(_pa, sm);
      upper.localToWorld(_pr);
      parent.worldToLocal(_pr);
      drv.position.copy(_pr);
      void _qb;
    }
    base(force);
  };
  return (u: ToolUpdate) => {
    st.upper = u.upper;
    st.raise = u.raise;
    st.side = u.side;
  };
}

function hexShape(w: number, h: number) {
  const s = new THREE.Shape();
  const pts: [number, number][] = [[0, h / 2], [w / 2, h / 4], [w / 2, -h / 4], [0, -h / 2], [-w / 2, -h / 4], [-w / 2, h / 4]];
  s.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  return s;
}

function aegis(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const k = keyOf('aegis', pal, 1);
  seg(g, pal, k, (b) => {
    b.add('frame', cyl(0.085, 0.09, 0.06, 14), 0, -0.02, 0);
    b.add('part', bbox(0.15, 0.1, 0.15, 0.03), 0, -0.08, 0);
  });
  const drv = new THREE.Group();
  drv.position.set(0, -0.15, 0.15);
  // emitter: kite plate (outer face +Z) with an energy lens and court trim
  seg(drv, pal, k + ':plate', (b) => {
    const kite = new THREE.Shape();
    kite.moveTo(0, 0.2); kite.lineTo(0.14, 0.07); kite.lineTo(0.09, -0.13); kite.lineTo(0, -0.24); kite.lineTo(-0.09, -0.13); kite.lineTo(-0.14, 0.07); kite.closePath();
    const geo = new THREE.ExtrudeGeometry(kite, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
    geo.translate(0, 0, -0.015);
    b.add('part', geo, 0, 0, 0);
    b.add('trim', torus(0.06, 0.009, 6, 20), 0, 0.0, 0.035, 0, 0, 0, false);
    b.add('energy', cyl(0.045, 0.045, 0.012, 18).rotateX(Math.PI / 2), 0, 0.0, 0.036, 0, 0, 0, false);
    b.add('part2', bbox(0.05, 0.3, 0.03, 0.01), 0, -0.02, -0.03);
    if (pal.tk === 'u') b.add('gold', ribbon([V(-0.13, 0.075, 0.03), V(0, 0.19, 0.03), V(0.13, 0.075, 0.03)], () => 0.01, 0.006, V(0, 0, 1), 8), 0, 0, 0);
  });
  // translucent energy field (hex), centred a little in front of the emitter
  const field = new THREE.Group();
  field.name = 'field';
  field.position.z = 0.06;
  const W = 1.05, H = 1.2;
  const fMat = new THREE.MeshBasicMaterial({ color: ctx.def.visual.accent, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const face = new THREE.Mesh(new THREE.ShapeGeometry(hexShape(W, H)), fMat);
  const rimMat = new THREE.MeshBasicMaterial({ color: ctx.def.visual.accent, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
  const rimPts = new THREE.Path(hexShape(W, H).getPoints()).getPoints().map((p) => new THREE.Vector3(p.x, p.y, 0));
  const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true, 'catmullrom', 0.05), 36, 0.012, 4, true), rimMat);
  // inner hex lattice lines
  const lat: THREE.Vector3[] = [];
  for (const y of [-0.3, 0, 0.3]) lat.push(V(-W * 0.42, y, 0), V(W * 0.42, y, 0));
  const lattice = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lat), new THREE.LineBasicMaterial({ color: ctx.def.visual.accent, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  field.add(face, rim, lattice);
  drv.add(field);
  const plateNode = node(drv, 0, 0, 0.09);
  g.add(drv);
  const drive = plateDriver(drv, V(0, -0.08, 0), V(0.15, 0.2, 0.04), 0.35, V(0, 0.05, 0.2), 0.1, 0.85);
  const tip = node(g, 0, -0.3, 0.2);
  return {
    object: g, tip, glow: [pal.get('energy')], fx: { plate: plateNode, field },
    update(u) {
      drive(u);
      const r = THREE.MathUtils.clamp(u.raise, 0, 1);
      const sm = r * r * (3 - 2 * r);
      field.visible = sm > 0.04;
      field.scale.setScalar(0.25 + 0.75 * sm);
      const flick = 0.9 + 0.1 * Math.sin(performance.now() * 0.02);
      fMat.opacity = (0.06 + 0.16 * sm) * flick;
      rimMat.opacity = 0.25 + 0.55 * sm;
    },
  };
}

export const ROYAL_TOOLS: Record<string, ToolSpec> = {
  // wrist -0.86, muzzle -0.66 -> -1.52 (like the focus laser)
  guard_lance: { frame: { upperLen: 0.46, foreLen: 0.4, forearm: 'light' }, build: lance },
  // wrist -0.84, muzzle -0.44 -> -1.28
  guard_bolt: { frame: { upperLen: 0.46, foreLen: 0.38, forearm: 'light' }, build: bolt },
  guard_aegis: { frame: { upperLen: 0.46, foreLen: 0.44, forearm: 'full' }, build: aegis },
};
