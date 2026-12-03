import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { clamp, damp } from '../engine/MathUtil';

export const STAND_HEIGHT = 1.75;
export const CROUCH_HEIGHT = 1.0;
const STAND_EYE = 1.62;
const CROUCH_EYE = 0.88;
const RADIUS = 0.32;
const STEP_UP = 0.55;
const GRAVITY = 22;

/** Pointer-lock first-person controller with crouch, sprint, jump, head-bob and noise. */
export class FPSController {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  crouching = false;
  private crouchT = 0;
  grounded = false;
  health = 100;
  maxHealth = 100;
  speedMul = 1;
  canSprint = true;
  /** False while carrying someone on the shoulder. */
  canJump = true;
  sprinting = false;
  moving = 0;
  private bobPhase = 0;
  private stepAcc = 0;
  private lastGroundY = 0;
  private fallStartY = 0;
  private wasGrounded = true;
  private airT = 0;
  /** Footfall hook (snow footprints): step, take-off and landing events. */
  onTrack: ((kind: 'step' | 'jump' | 'land', sprint: boolean, airT: number) => void) | null = null;
  lastMouse: [number, number] = [0, 0];
  private regenDelay = 0;
  safePos = new THREE.Vector3();
  private safeTimer = 0;
  shake = 0;
  /** -1 (left) .. 1 (right), smoothed. */
  lean = 0;
  /** World-space eye offset caused by leaning. */
  readonly leanOffset = new THREE.Vector3();
  /** Aim-down-sights blend 0..1. */
  aimT = 0;
  aiming = false;
  lastHitFrom: THREE.Vector3 | null = null;

  constructor(private game: Game) {}

  get height(): number { return this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT; }
  get eyeHeight(): number { return STAND_EYE + (CROUCH_EYE - STAND_EYE) * this.crouchT; }
  get radius(): number { return RADIUS; }
  /** World-space eye position. */
  eye(out = new THREE.Vector3()): THREE.Vector3 { return out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z).add(this.leanOffset); }
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  teleport(x: number, y: number, z: number, yaw?: number): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    this.pitch = 0;
    this.safePos.copy(this.pos);
  }

  damage(amount: number, from?: THREE.Vector3): void {
    if (this.health <= 0) return;
    if (from) this.lastHitFrom = from.clone();
    this.health = Math.max(0, this.health - amount);
    this.regenDelay = 5;
    this.shake = Math.min(1, this.shake + amount / 30);
    this.game.hud.flashDamage();
    this.game.sound.hurt();
  }

  /** Weapon kick: camera climbs and drifts a little. */
  addRecoil(up: number, side: number): void {
    this.pitch = clamp(this.pitch + up * (1 - 0.4 * this.aimT), -1.5, 1.5);
    this.yaw += side;
    this.shake = Math.min(1, this.shake + up * 2);
  }

  canStand(): boolean {
    return !this.game.world.overlapsCircle(this.pos.x, this.pos.z, RADIUS * 0.9, this.pos.y + CROUCH_HEIGHT, this.pos.y + STAND_HEIGHT);
  }

  update(dt: number, allowInput: boolean): void {
    const input = this.game.input;
    const world = this.game.world;

    // ---- look
    const [mdx, mdy] = allowInput ? input.takeMouse() : [0, 0];
    this.lastMouse = [mdx, mdy];
    const sens = this.game.settings.sensitivity * 0.0022 * Math.min(1, this.game.camera.fov / 75);
    this.yaw -= mdx * sens;
    this.pitch = clamp(this.pitch - mdy * sens * (this.game.settings.invertY ? -1 : 1), -1.5, 1.5);

    // ---- stance
    if (allowInput && input.wasPressed('KeyC')) {
      if (this.crouching) { if (this.canStand()) this.crouching = false; else this.game.hud.toast('No room to stand'); }
      else this.crouching = true;
    }
    this.crouchT = damp(this.crouchT, this.crouching ? 1 : 0, 12, dt);

    // ---- move intent
    let mx = 0, mz = 0;
    if (allowInput) {
      if (input.isDown('KeyW')) mz -= 1;
      if (input.isDown('KeyS')) mz += 1;
      if (input.isDown('KeyA')) mx -= 1;
      if (input.isDown('KeyD')) mx += 1;
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }
    this.sprinting = allowInput && this.canSprint && input.isDown('ShiftLeft') && mz < 0 && !this.crouching && len > 0 && !this.aiming;

    // ---- lean (Q / E), limited by walls beside the head
    let leanIn = 0;
    if (allowInput && !this.sprinting) { if (input.isDown('KeyQ')) leanIn -= 1; if (input.isDown('KeyE')) leanIn += 1; }
    if (leanIn !== 0) {
      const rx = Math.cos(this.yaw) * leanIn, rz = -Math.sin(this.yaw) * leanIn;
      const ey = this.pos.y + this.eyeHeight;
      const hit = this.game.world.raycast(this.pos.x, ey, this.pos.z, rx, 0, rz, 0.9, 'any');
      if (hit) leanIn *= Math.max(0, Math.min(1, (hit.t - 0.3) / 0.5));
    }
    this.lean = damp(this.lean, leanIn, 9, dt);
    this.leanOffset.set(Math.cos(this.yaw) * this.lean * 0.48, -Math.abs(this.lean) * 0.07, -Math.sin(this.yaw) * this.lean * 0.48);
    this.aimT = damp(this.aimT, this.aiming ? 1 : 0, 14, dt);
    if (this.sprinting && this.crouching) this.sprinting = false;
    const base = this.crouching ? 2.2 : this.sprinting ? 7.2 : 4.2;
    const speed = base * this.speedMul * (1 - 0.4 * this.aimT) * (1 - 0.35 * Math.abs(this.lean));
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // local (mx right, mz back) -> world
    const wx = mx * cy + mz * sy;
    const wz = -mx * sy + mz * cy;
    const accel = this.grounded ? 14 : 3;
    this.vel.x = damp(this.vel.x, wx * speed, accel, dt);
    this.vel.z = damp(this.vel.z, wz * speed, accel, dt);

    if (allowInput && input.wasPressed('Space') && this.grounded) {
      if (this.crouching) { if (this.canStand()) this.crouching = false; }
      else if (!this.canJump) { /* carrying */ }
      else { this.vel.y = 7.2; this.grounded = false; this.game.sound.jump(); this.onTrack?.('jump', this.sprinting, 0); }
    }

    // ---- integrate horizontal with collision
    const h = this.height;
    let nx = this.pos.x + this.vel.x * dt;
    let nz = this.pos.z + this.vel.z * dt;
    const feet = this.pos.y;
    [nx, nz] = world.resolveCircle(nx, nz, RADIUS, feet + STEP_UP, feet + h);
    // characters / vehicles block too
    [nx, nz] = this.game.resolveDynamicBlockers(nx, nz, RADIUS, feet, feet + h);
    this.pos.x = nx; this.pos.z = nz;

    // ---- vertical
    this.vel.y -= GRAVITY * dt;
    let ny = this.pos.y + this.vel.y * dt;
    const ground = world.groundHeight(this.pos.x, this.pos.z, this.pos.y + STEP_UP, RADIUS * 0.6);
    if (this.vel.y > 0) {
      const ceil = world.ceilingHeight(this.pos.x, this.pos.z, this.pos.y + h - 0.05, RADIUS * 0.6);
      if (ny + h > ceil) { ny = ceil - h; this.vel.y = 0; }
    }
    if (ny <= ground) {
      ny = ground;
      if (!this.wasGrounded) {
        this.onTrack?.('land', this.sprinting, this.airT);
        const fall = this.fallStartY - ground;
        if (fall > 1.2) { this.game.sound.footstep(1.4); this.game.noise.emit(this.pos, 7, 'land'); }
        if (fall > 7) this.damage((fall - 7) * 9);
      }
      this.vel.y = 0;
      this.grounded = true;
    } else if (this.wasGrounded && this.vel.y <= 0 && ground > -Infinity && this.pos.y - ground < 0.6) {
      // stick to stairs going down
      ny = ground; this.vel.y = 0; this.grounded = true;
    } else {
      this.grounded = false;
    }
    if (this.grounded) this.lastGroundY = ny;
    if (this.wasGrounded && !this.grounded) this.fallStartY = this.pos.y;
    this.wasGrounded = this.grounded;
    this.airT = this.grounded ? 0 : this.airT + dt;
    this.pos.y = ny;

    // fell into the sea / chasm
    if (this.pos.y < -35) {
      this.damage(35);
      this.teleport(this.safePos.x, this.safePos.y + 0.5, this.safePos.z);
      this.game.hud.toast('You fell. Returned to last safe position.');
    }
    this.safeTimer += dt;
    if (this.grounded && this.safeTimer > 1) { this.safeTimer = 0; this.safePos.copy(this.pos); }

    // ---- footsteps & noise
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.moving = clamp(hs / 4.2, 0, 1.4);
    if (this.grounded && hs > 0.6) {
      this.stepAcc += hs * dt;
      const stride = this.sprinting ? 2.1 : this.crouching ? 1.1 : 1.6;
      if (this.stepAcc > stride) {
        this.stepAcc = 0;
        const loud = this.sprinting ? 1 : this.crouching ? 0.25 : 0.55;
        this.game.sound.footstep(loud);
        const radius = this.sprinting ? 13 : this.crouching ? 1.2 : 4;
        this.game.noise.emit(this.pos, radius, 'footstep');
        this.onTrack?.('step', this.sprinting, 0);
      }
    }
    this.bobPhase += dt * hs * (this.sprinting ? 1.6 : 2.0) * (this.grounded ? 1 : 0);

    // ---- regen
    this.regenDelay -= dt;
    if (this.regenDelay < 0 && this.health > 0 && this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + 6 * dt);
    this.shake = Math.max(0, this.shake - dt * 2);
  }

  applyCamera(cam: THREE.PerspectiveCamera): void {
    const bobA = this.grounded ? Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 4.2) : 0;
    const by = Math.sin(this.bobPhase * 2) * 0.035 * bobA;
    const bx = Math.cos(this.bobPhase) * 0.025 * bobA;
    const sh = this.shake * 0.05;
    const k = 1 - 0.75 * this.aimT; // steadier bob while aiming
    cam.position.set(
      this.pos.x + bx * k * Math.cos(this.yaw) + (Math.random() - 0.5) * sh + this.leanOffset.x,
      this.pos.y + this.eyeHeight + by * k + (Math.random() - 0.5) * sh + this.leanOffset.y,
      this.pos.z - bx * k * Math.sin(this.yaw) + this.leanOffset.z,
    );
    cam.rotation.set(this.pitch, this.yaw, Math.cos(this.bobPhase) * 0.004 * bobA - this.lean * 0.21, 'YXZ');
  }
}
