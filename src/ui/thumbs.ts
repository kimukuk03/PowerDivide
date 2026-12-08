import * as THREE from 'three';
import { PARTS } from '../config/parts';
import { buildPartModel } from '../robot/partModels';
import { DEFAULT_LOOK, lookKey, type RobotLook } from '../robot/contract';
import { disposeObject } from '../core/utils';

/**
 * Phase 6.1 part thumbnails for the salvage panel: the REAL part model (with its donor colours)
 * rendered once into a small offscreen canvas and cached as a data URL by part id + look.
 * One tiny WebGL context for the whole game; created on first use.
 */
const SIZE = 112;
const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let failed = false;

function setup() {
  if (renderer || failed) return;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2620, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 2.5);
    scene.add(key);
    camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  } catch {
    failed = true;
    renderer = null;
  }
}

/** Data URL of a part thumbnail ('' if WebGL is unavailable). */
export function partThumb(partId: string, look: RobotLook | null | undefined): string {
  const lk = look ?? DEFAULT_LOOK;
  const key = `${partId}|${lookKey(lk)}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  setup();
  if (!renderer || !scene || !camera) { cache.set(key, ''); return ''; }
  const def = PARTS[partId];
  const model = buildPartModel(def, { look: lk, side: 1 });
  const obj = model.object;
  const holder = new THREE.Group();
  holder.add(obj);
  // 3/4 view; arms hang along -Y, legs stand on the ground
  holder.rotation.set(0.15, def.slotType === 'arm' ? -0.7 : 0.6, def.slotType === 'arm' ? 0.35 : 0);
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(0.05, box.getSize(new THREE.Vector3()).length() * 0.5);
  const d = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02;
  camera.position.set(c.x + d * 0.35, c.y + d * 0.3, c.z + d * 0.88);
  camera.lookAt(c);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(holder);
  disposeObject(holder);
  cache.set(key, url);
  return url;
}
