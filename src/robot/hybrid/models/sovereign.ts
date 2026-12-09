import * as THREE from 'three';
import type { BodyBuild, RobotLook } from '../../contract';
import { sph } from '../../models/bodyKit';
import { SOV_MATS, SpecialPalette, addMat } from '../../models/boss/sov_kit';
import { buildCoat } from '../../models/boss/sov_coat';
import { SOV_LAYOUT, sovereignAnimator } from '../../models/boss/sov_anim';
import { setSovArmDresser } from '../../models/boss/sov_arm';
import { setSovLegsDresser } from '../../models/boss/sov_legs';
import { ART } from '../../../config/art';
import { hasKit, instSeg, kitSegNames } from '../glb';
import { registerHybrid } from '../index';

/**
 * Phase 10A hybrid final boss "Sovereign" (Agent S, stages 1-2): Blender-made torso + head, arm and leg exteriors
 * (blender/models/sovereign.py -> src/assets/models/sovereign.glb) on the Phase 9 wiring.
 *
 * Everything except the torso / head geometry is the procedural sovereign's: SpecialPalette(SOV_MATS)
 * finish, SOV_LAYOUT sockets, sovereignAnimator (clips, coat, orb, conduit glow), the ceremonial coat
 * (fx.coat / fx.clasp) and the charge orb (fx.orb). Arms (sov_arm skinned hands) and legs (sov_legs)
 * come from the part system (sovereign_arm / legs_sovereign): stage 2 dresses them through the small hooks
 * setSovArmDresser / setSovLegsDresser (sov_arm.ts / sov_legs.ts keep the skeleton, skinned hands, gait,
 * hover flares and nodes; only the exterior geometry comes from the GLB segments armU_<s> / armF_<s>,
 * pelvis, thigh_<s> / shin_<s> / foot_<s>, with the procedural plate ids / zones / regions).
 *
 * Plate ids / zones are the procedural ones: chest.L / chest.R (chest), collar, flank.L / flank.R
 * (chestOuter), back (back), shoulder.L / shoulder.R (shoulder), abdomen / waist (pelvis), face (head),
 * head.shell / head.crown (headOuter). The head keeps the named 'eyes' node (rig.expr smile).
 * glow / energy / eye use the palette's own (non vertex-colour) materials so the animator's conduit
 * pulse drives exactly the meshes it drives on the procedural body.
 */
function body(look: RobotLook): BodyBuild | null {
  if (!hasKit('sovereign')) return null;
  const pal = new SpecialPalette(look, SOV_MATS);
  const glow = pal.get('glow'), energy = pal.get('energy');
  const mats = { glow, energy, eye: pal.get('eye') };

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  const t = instSeg(torso, pal, 'sovereign', 'torso', { mats, core: energy, region: 'torso' });
  const headInner = new THREE.Group();
  const h = instSeg(headInner, pal, 'sovereign', 'head', { mats, region: 'head' });
  if (!t || !h || !t.count || !h.count) return null;
  const head = new THREE.Group();
  head.add(headInner);

  // coat (worn at fight start; animated by the animator) + charge orb: same as the procedural body
  const coat = buildCoat(look);
  torso.add(coat.group);
  const orb = new THREE.Mesh(sph(0.07, 16, 12), addMat(0xffe6b8, 0.7));
  orb.add(new THREE.Mesh(sph(0.035, 12, 8), addMat(0xffffff, 0.95)));
  orb.name = 'orb';
  orb.visible = false;
  orb.onBeforeRender = () => {
    if (performance.now() - ((orb.userData.stamp as number) ?? 0) > 300) orb.visible = false;
  };
  torso.add(orb);

  // integrated core (the sternum lens is `energy`, driven by the animator): coreMat stays unattached
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0xffe0a0 });
  return {
    torso, head, coreMat, manipulator: null,
    layout: {
      hipHeight: SOV_LAYOUT.hipHeight,
      head: SOV_LAYOUT.head.clone(),
      core: SOV_LAYOUT.core.clone(),
      armL: SOV_LAYOUT.armL.clone(),
      armR: SOV_LAYOUT.armR.clone(),
      back: SOV_LAYOUT.back.clone(),
    },
    animator: sovereignAnimator(coat, orb, torso, [glow, energy]),
    fx: { coat: coat.group, orb, clasp: coat.clasp },
  };
}

registerHybrid('sovereign', { body });

// ------------------------------------------------------------------ stage 2: arm / leg exteriors
const ARM_SEGS = ['armU_L', 'armU_R', 'armF_L', 'armF_R'];
const LEG_SEGS = ['pelvis', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
const kitHas = (segs: string[]) => {
  if (!ART.hybrid.sovereign || !hasKit('sovereign')) return false;
  const names = new Set(kitSegNames('sovereign'));
  return segs.every((n) => names.has(n));
};
const emissive = (pal: SpecialPalette) => ({ glow: pal.get('glow'), energy: pal.get('energy'), eye: pal.get('eye') });

setSovArmDresser((ctx, pal, upper, fore) => {
  if (!kitHas(ARM_SEGS)) return null;
  const sd = ctx.side > 0 ? 'L' : 'R';
  const mats = emissive(pal);
  instSeg(upper, pal, 'sovereign', 'armU_' + sd, { mats, region: 'arm' });
  const f = instSeg(fore, pal, 'sovereign', 'armF_' + sd, { mats, region: 'arm' });
  const vanes: THREE.Object3D[] = [];
  for (const k of [1, -1]) {
    const v = f?.nodes.get('vane.' + k);
    if (v) { v.userData.sx = k; vanes.push(v); }
  }
  return vanes;
});

setSovLegsDresser((_look, pal) => {
  if (!kitHas(LEG_SEGS)) return null;
  const mats = emissive(pal);
  return ({ pelvis, legs }) => {
    instSeg(pelvis, pal, 'sovereign', 'pelvis', { mats, region: 'legs' });
    for (const l of legs) {
      const sd = l.side > 0 ? 'L' : 'R';
      instSeg(l.hip, pal, 'sovereign', 'thigh_' + sd, { mats });
      instSeg(l.knee, pal, 'sovereign', 'shin_' + sd, { mats });
      instSeg(l.ankle, pal, 'sovereign', 'foot_' + sd, { mats });
    }
  };
});
