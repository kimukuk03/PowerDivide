import * as THREE from 'three';
import type { BodyBuild, RobotLook } from '../../contract';
import { sph } from '../../models/bodyKit';
import { SOV_MATS, SpecialPalette, addMat } from '../../models/boss/sov_kit';
import { buildCoat } from '../../models/boss/sov_coat';
import { SOV_LAYOUT, sovereignAnimator } from '../../models/boss/sov_anim';
import { hasKit, instSeg } from '../glb';
import { registerHybrid } from '../index';

/**
 * Phase 10A hybrid final boss "Sovereign" (Agent S, stage 1): Blender-made torso + head exterior
 * (blender/models/sovereign.py -> src/assets/models/sovereign.glb) on the Phase 9 wiring.
 *
 * Everything except the torso / head geometry is the procedural sovereign's: SpecialPalette(SOV_MATS)
 * finish, SOV_LAYOUT sockets, sovereignAnimator (clips, coat, orb, conduit glow), the ceremonial coat
 * (fx.coat / fx.clasp) and the charge orb (fx.orb). Arms (sov_arm skinned hands) and legs (sov_legs)
 * stay procedural in stage 1 (they come from the part system, not from the body).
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
