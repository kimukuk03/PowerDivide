import * as THREE from 'three';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

/** Shortest signed angle difference b - a in radians. */
export function angleDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dampAngle(a: number, b: number, rate: number, dt: number) {
  return a + angleDiff(a, b) * (1 - Math.exp(-rate * dt));
}

/** Yaw for a robot whose local forward is +Z. */
export const yawOf = (dx: number, dz: number) => Math.atan2(dx, dz);

export function formatTime(sec: number) {
  if (!isFinite(sec) || sec > 5999) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Disposes geometries and materials of an object tree (removed from the scene by the caller). */
export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o) => {
    if (o.userData.sharedResources) return;
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) mat.dispose();
  });
}

export function mesh(
  geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadows = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadows;
  m.receiveShadow = shadows;
  return m;
}

export function stdMat(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.35, ...opts });
}
