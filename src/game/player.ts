import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { PARTS, SLOT_LABEL, slotsForType, type SlotId, type WeaponStats } from '../config/parts';
import { RobotRig, armAngle } from '../robot/rig';
import { resolveCircle } from '../core/collision';
import { angleDiff, clamp, damp, yawOf } from '../core/utils';
import type { Input } from '../core/input';
import type { PartPickup } from './pickups';
import type { Game } from './game';

export type ArmSlot = 'armL' | 'armR';
export type Action =
  | { kind: 'install'; slot: SlotId; pickup: PartPickup; t: number; total: number }
  | { kind: 'remove'; slot: SlotId; t: number; total: number };
export type Menu =
  | { kind: 'install'; pickup: PartPickup; options: SlotId[] }
  | { kind: 'remove'; options: SlotId[] };

export type Loadout = Record<SlotId, string | null>;

interface ArmState {
  cooldown: number;
  /** >= 0 while winding up. */
  windup: number;
  windupTotal: number;
  sinceStrike: number;
}

/** Effective weapon stats for a slot given a loadout (applies extra-slot modifiers). */
export function effectiveWeapon(loadout: Loadout, slot: ArmSlot): WeaponStats & { partName: string } {
  const def = PARTS[loadout[slot] ?? 'stub'];
  const w = def.weapon!;
  const mods = loadout.extra ? PARTS[loadout.extra].modifiers : undefined;
  return {
    ...w,
    partName: def.name,
    damage: w.damage * (mods?.damageMul ?? 1),
    cooldown: w.cooldown / (mods?.rateMul ?? 1),
  };
}

export function loadoutUpkeep(loadout: Loadout): number {
  let u = BALANCE.battery.baseUpkeep;
  for (const id of Object.values(loadout)) if (id) u += PARTS[id].upkeep;
  return u;
}

const ARM_BUTTON: Record<ArmSlot, number> = { armL: 0, armR: 2 };

export class Player {
  readonly rig: RobotRig;
  readonly pos: THREE.Vector3;
  readonly radius = BALANCE.player.radius;
  private vel = new THREE.Vector3();
  private knock = new THREE.Vector3();
  battery: number = BALANCE.battery.start;
  durability: number = BALANCE.durability.start;
  steel: number = BALANCE.steel.start;
  loadout: Loadout = { armL: 'basic_arm', armR: 'basic_arm', extra: null };
  arms: Record<ArmSlot, ArmState> = {
    armL: { cooldown: 0, windup: -1, windupTotal: 0, sinceStrike: 9 },
    armR: { cooldown: 0, windup: -1, windupTotal: 0, sinceStrike: 9 },
  };
  action: Action | null = null;
  menu: Menu | null = null;
  alive = true;
  deathReason = '';
  /** Smoothed actual consumption (upkeep + movement + attacks), per second. */
  drainRate = 0;
  private spentThisStep = 0;
  private aimYaw = Math.PI;
  private moveYaw = Math.PI;
  private dashT = 0;
  private dashCd = 0;
  private iFrames = 0;
  private repairCd = 0;
  private deadT = 0;
  private sparkT = 0;

  constructor(private game: Game, x: number, z: number) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.rig = new RobotRig({ bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 });
    for (const s of ['armL', 'armR', 'extra'] as SlotId[]) this.rig.setPart(s, this.loadout[s]);
    this.rig.root.position.copy(this.pos);
    game.world.add(this.rig.root);
  }

  get upkeep() { return loadoutUpkeep(this.loadout); }
  get isLocked() { return this.action !== null; }

  hitTest(p: THREE.Vector3, r: number) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const rr = this.radius + r;
    return dx * dx + dz * dz < rr * rr && p.y >= 0 && p.y <= 2.4;
  }

  addBattery(n: number) {
    this.battery = Math.min(BALANCE.battery.max, this.battery + n);
    this.game.hud.toast(`+${Math.round(n)} battery`, 'battery');
  }

  addSteel(n: number) {
    this.steel += n;
    this.game.hud.toast(`+${n} steel`, 'steel');
  }

  private spend(n: number) {
    this.battery -= n;
    this.spentThisStep += n;
  }

  takeDamage(amount: number, dir: THREE.Vector3, knockback: number) {
    if (!this.alive || this.iFrames > 0) return;
    this.durability -= amount;
    this.iFrames = BALANCE.player.hurtIFrames;
    this.rig.flash = 1;
    // Installing/removing robots are bolted down: no knockback, but still take full damage.
    if (!this.action) this.knock.addScaledVector(dir, knockback);
    this.game.camera.addShake(0.15 + amount * 0.012);
    this.game.hud.hurt();
  }

  update(dt: number, input: Input) {
    if (!this.alive) {
      this.updateDead(dt);
      return;
    }
    const P = BALANCE.player;
    this.dashCd -= dt;
    this.iFrames -= dt;
    this.repairCd -= dt;
    this.spentThisStep = 0;

    this.handleInteraction(input);

    // --- aim (independent of movement) ---
    const aim = this.game.aimPoint;
    const ax = aim.x - this.pos.x, az = aim.z - this.pos.z;
    if (ax * ax + az * az > 0.04) this.aimYaw = yawOf(ax, az);

    // --- movement (screen-relative: camera never rotates, so W = world -Z) ---
    const mv = new THREE.Vector3(
      (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), 0,
      (input.down('KeyS') ? 1 : 0) - (input.down('KeyW') ? 1 : 0),
    );
    if (mv.lengthSq() > 0) mv.normalize();
    if (this.action) mv.set(0, 0, 0);

    if (input.wasPressed('ShiftLeft') || input.wasPressed('ShiftRight')) this.tryDash(mv);

    if (this.dashT > 0) {
      this.dashT -= dt;
      if (Math.random() < 0.6) this.game.effects.sparks(this.pos.clone().setY(0.3), 1, 0x80e0ff, 2);
    } else {
      const target = mv.clone().multiplyScalar(P.moveSpeed);
      const rate = P.accel / P.moveSpeed;
      this.vel.x = damp(this.vel.x, target.x, rate, dt);
      this.vel.z = damp(this.vel.z, target.z, rate, dt);
    }
    this.pos.addScaledVector(this.vel, dt);
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.exp(-9 * dt));
    resolveCircle(this.pos, this.radius, this.game.obstacles);

    const speed = Math.hypot(this.vel.x, this.vel.z);
    const moving = mv.lengthSq() > 0;
    if (moving) this.moveYaw = yawOf(mv.x, mv.z);
    else if (speed < 0.5) this.moveYaw = this.aimYaw;
    // Walking backwards: keep legs facing the aim and let them walk in reverse visually.
    let legYaw = this.moveYaw;
    if (moving && Math.abs(angleDiff(this.aimYaw, this.moveYaw)) > Math.PI * 0.6) legYaw = this.moveYaw + Math.PI;

    // --- attacks ---
    for (const slot of ['armL', 'armR'] as ArmSlot[]) this.updateArm(slot, dt, input);

    // --- repair ---
    if (input.wasPressed('KeyR')) this.tryRepair();

    // --- battery drain (frame-rate independent: everything scaled by dt) ---
    this.spend(this.upkeep * dt);
    if (moving) this.spend(BALANCE.battery.moveDrain * dt);
    this.drainRate = damp(this.drainRate, this.spentThisStep / dt, 1.2, dt);

    // --- install / remove progress ---
    this.updateAction(dt);

    // --- visuals ---
    this.rig.root.position.copy(this.pos);
    this.rig.crouch = damp(this.rig.crouch, this.action ? 1 : 0, 10, dt);
    this.rig.update(dt, clamp(speed / P.moveSpeed, 0, 1), legYaw, this.aimYaw);
    this.rig.setCoreLevel(this.battery / BALANCE.battery.max);
    // blink while invulnerable after a dash
    this.rig.root.visible = !(this.dashT > 0 && Math.floor(this.dashT * 40) % 2 === 0);

    // --- death ---
    if (this.battery <= 0) this.die('POWER DEPLETED');
    else if (this.durability <= 0) this.die('FRAME DESTROYED');
  }

  private tryDash(mv: THREE.Vector3) {
    const P = BALANCE.player;
    if (this.action || this.dashCd > 0) return;
    const dir = mv.lengthSq() > 0 ? mv.clone() : new THREE.Vector3(Math.sin(this.aimYaw), 0, Math.cos(this.aimYaw));
    this.vel.copy(dir).multiplyScalar(P.dashSpeed);
    this.dashT = P.dashTime;
    this.dashCd = P.dashCooldown;
    this.iFrames = Math.max(this.iFrames, P.dashIFrames);
    this.spend(P.dashCost);
    this.game.effects.ringPulse(this.pos, 0x80e0ff, 1.5, 0.25);
  }

  private tryRepair() {
    const S = BALANCE.steel;
    if (this.repairCd > 0) return;
    if (this.durability >= BALANCE.durability.max) { this.game.hud.toast('Durability already full'); return; }
    if (this.steel < S.repairCost) { this.game.hud.toast(`Need ${S.repairCost} steel to repair`, 'warn'); return; }
    this.steel -= S.repairCost;
    this.durability = Math.min(BALANCE.durability.max, this.durability + S.repairAmount);
    this.repairCd = S.repairCooldown;
    this.game.effects.sparks(this.pos.clone().setY(1.4), 14, 0xc0d0e0, 4);
    this.game.hud.toast(`Repaired +${S.repairAmount} durability`, 'steel');
  }

  private updateArm(slot: ArmSlot, dt: number, input: Input) {
    const a = this.arms[slot];
    a.cooldown -= dt;
    a.sinceStrike += dt;
    const busy = this.action?.slot === slot;
    const w = effectiveWeapon(this.loadout, slot);

    if (a.windup >= 0) {
      a.windup -= dt;
      if (busy) a.windup = -1; // interrupted
      else if (a.windup < 0) this.strike(slot, w);
    } else if (!busy && input.mouseDown(ARM_BUTTON[slot]) && a.cooldown <= 0) {
      a.cooldown = w.cooldown;
      a.windupTotal = w.windup;
      this.spend(w.energy);
      if (w.windup > 0) a.windup = w.windup;
      else this.strike(slot, w);
    }

    const frac = a.windup >= 0 && a.windupTotal > 0 ? 1 - a.windup / a.windupTotal : null;
    let angle = armAngle(w.style, frac, a.sinceStrike);
    if (busy) {
      // the arm being worked on hangs limp and twitches
      angle = -0.1 + Math.sin(performance.now() * 0.03) * 0.05;
    }
    this.rig.setArmAngle(slot, angle);
  }

  private strike(slot: ArmSlot, w: WeaponStats) {
    const g = this.game;
    const a = this.arms[slot];
    a.windup = -1;
    a.sinceStrike = 0;
    const dir = new THREE.Vector3(Math.sin(this.aimYaw), 0, Math.cos(this.aimYaw));

    if (w.kind === 'ranged') {
      const from = new THREE.Vector3();
      this.rig.setArmAngle(slot, armAngle(w.style, null, 0.2)); // measure muzzle at aim pose
      this.rig.muzzleWorld(slot, from);
      const aim = g.aimPoint;
      const to = new THREE.Vector3(aim.x - from.x, 0, aim.z - from.z);
      if (to.lengthSq() > 1.5 * 1.5) dir.copy(to.normalize());
      g.projectiles.spawn('player', from, dir, w.projectileSpeed ?? 30, w.damage, w.range, w.knockback);
      g.effects.flash(from, 0xa0f0ff, 0.3, 0.05);
      g.effects.sparks(from, 3, 0xa0f0ff, 3);
      if (w.shake) g.camera.addShake(w.shake);
      return;
    }

    // melee: cone in the aim direction
    let hits = 0;
    const arc = THREE.MathUtils.degToRad(w.arcDeg) / 2;
    for (const e of g.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > w.range + e.radius) continue;
      const ang = Math.abs(angleDiff(this.aimYaw, yawOf(dx, dz)));
      if (ang > arc && d > e.radius + this.radius + 0.15) continue;
      const kdir = new THREE.Vector3(dx, 0, dz).normalize();
      e.takeDamage(w.damage, kdir, w.knockback);
      const hp = e.pos.clone().addScaledVector(kdir, -e.radius * 0.8).setY(1.3 * e.def.scale);
      g.effects.sparks(hp, w.style === 'slam' ? 22 : 10, 0xffd060, w.style === 'slam' ? 10 : 7);
      g.effects.debris(hp, w.style === 'slam' ? 4 : 1, e.def.bodyColor, 4);
      g.effects.flash(hp, 0xffffff, w.style === 'slam' ? 0.6 : 0.3);
      hits++;
    }
    if (w.style === 'slam') {
      // ground impact feedback even on a whiff
      const impact = this.pos.clone().addScaledVector(dir, Math.min(w.range * 0.6, 2));
      g.effects.ringPulse(impact, 0xf2b630, w.range * 0.9, 0.3);
      g.effects.debris(impact.setY(0.2), 4, 0x4a4540, 4);
      g.camera.addShake(hits ? (w.shake ?? 0.2) : 0.12);
    } else if (hits && w.shake) g.camera.addShake(w.shake);
    if (hits && w.hitstop) g.hitstop(w.hitstop);
  }

  // ------------------------------------------------------------------ interaction
  private handleInteraction(input: Input) {
    const hud = this.game.hud;
    // ESC: cancel action first, then close menu.
    if (input.wasPressed('Escape')) {
      if (this.action) { this.cancelAction(); return; }
      if (this.menu) { this.menu = null; return; }
    }
    if (this.action) return;

    // Auto-close install menu if the part is out of reach.
    if (this.menu?.kind === 'install') {
      const p = this.menu.pickup.group.position;
      if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > BALANCE.player.interactRadius + 1) this.menu = null;
    }

    if (input.wasPressed('KeyE')) {
      if (this.menu) { this.menu = null; return; }
      const near = this.game.pickups.nearestPart(this.pos, BALANCE.player.interactRadius);
      if (near) this.menu = { kind: 'install', pickup: near, options: slotsForType(near.def.slotType) };
      return;
    }
    if (input.wasPressed('KeyX')) {
      if (this.menu?.kind === 'remove') { this.menu = null; return; }
      const options = (['armL', 'armR', 'extra'] as SlotId[]).filter((s) => this.loadout[s] !== null);
      if (options.length === 0) { hud.toast('Nothing to remove', 'warn'); return; }
      this.menu = { kind: 'remove', options };
      return;
    }

    const n = input.digitPressed();
    if (n && this.menu && n <= this.menu.options.length) {
      const slot = this.menu.options[n - 1];
      if (this.menu.kind === 'install') this.startInstall(this.menu.pickup, slot);
      else this.startRemove(slot);
      this.menu = null;
    }
  }

  private startInstall(pickup: PartPickup, slot: SlotId) {
    if (!this.game.pickups.parts.includes(pickup)) return;
    pickup.reserved = true;
    this.action = { kind: 'install', slot, pickup, t: 0, total: pickup.def.installTime };
    this.vel.set(0, 0, 0);
    this.game.hud.toast(`Installing ${pickup.def.name} -> ${SLOT_LABEL[slot]}  [ESC] cancel`);
  }

  private startRemove(slot: SlotId) {
    const id = this.loadout[slot];
    if (!id) return;
    this.action = { kind: 'remove', slot, t: 0, total: PARTS[id].removeTime };
    this.vel.set(0, 0, 0);
  }

  /** Cancelling never loses or duplicates parts: nothing changes until completion. */
  cancelAction() {
    if (!this.action) return;
    if (this.action.kind === 'install') this.action.pickup.reserved = false;
    this.action = null;
    this.game.hud.toast('Cancelled');
  }

  private updateAction(dt: number) {
    const act = this.action;
    if (!act) return;
    act.t += dt;
    // sparks at the socket being worked on
    this.sparkT -= dt;
    if (this.sparkT <= 0) {
      this.sparkT = 0.08;
      const p = new THREE.Vector3();
      this.rig.socketWorld(act.slot, p);
      this.game.effects.sparks(p, 2, act.kind === 'install' ? 0x80f0ff : 0xffa040, 3);
    }
    if (act.t < act.total) return;

    const g = this.game;
    const slot = act.slot;
    const old = this.loadout[slot];
    const dropPos = () => {
      const side = slot === 'armL' ? 1 : slot === 'armR' ? -1 : 0;
      const yaw = this.aimYaw + side * Math.PI / 2 + (side === 0 ? Math.PI : 0);
      return new THREE.Vector3(this.pos.x + Math.sin(yaw) * 1.4, 0, this.pos.z + Math.cos(yaw) * 1.4);
    };

    if (act.kind === 'install') {
      const pickup = act.pickup;
      if (!g.pickups.parts.includes(pickup)) { this.action = null; return; }
      const newId = pickup.partId;
      g.pickups.removePart(pickup);
      if (old && PARTS[old].droppable) g.pickups.addPart(old, dropPos());
      this.loadout[slot] = newId;
      g.hud.toast(`${PARTS[newId].name} installed (${SLOT_LABEL[slot]})`, 'good');
    } else {
      if (old) g.pickups.addPart(old, dropPos());
      this.loadout[slot] = null;
      g.hud.toast(`${old ? PARTS[old].name : 'Part'} removed (${SLOT_LABEL[slot]})`);
    }
    this.rig.setPart(slot, this.loadout[slot]);
    if (slot !== 'extra') this.arms[slot] = { cooldown: 0.2, windup: -1, windupTotal: 0, sinceStrike: 9 };
    const p = new THREE.Vector3();
    this.rig.socketWorld(slot, p);
    g.effects.sparks(p, 16, 0xa0f0ff, 6);
    g.effects.ringPulse(this.pos, 0x80f0ff, 2, 0.4);
    this.action = null;
  }

  // ------------------------------------------------------------------ death
  private die(reason: string) {
    if (!this.alive) return;
    if (this.action) this.cancelAction();
    this.menu = null;
    this.alive = false;
    this.deathReason = reason;
    this.battery = Math.max(0, this.battery);
    this.durability = Math.max(0, this.durability);
    const c = this.pos.clone().setY(1.2);
    this.game.effects.sparks(c, 30, reason === 'POWER DEPLETED' ? 0x40e0ff : 0xffd060, 8);
    this.game.effects.debris(c, 8, 0xc8cdd3, 5);
    this.game.camera.addShake(0.4);
  }

  private updateDead(dt: number) {
    this.deadT += dt;
    const k = Math.min(1, this.deadT / 0.6);
    this.rig.root.visible = true;
    this.rig.upper.rotation.x = k * 1.2;
    this.rig.upper.position.y = 0.95 - k * 0.5;
    this.rig.setCoreLevel(0);
    this.rig.update(0, 0, this.moveYaw, this.aimYaw);
    this.rig.upper.rotation.x = k * 1.2;
    this.rig.upper.position.y = 0.95 - k * 0.5;
  }

  dispose() {
    this.rig.dispose();
  }
}
