import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { CarModel } from './CarModel';
import { CollisionWorld, type Collider } from '../engine/Physics';
import { Destructible } from '../world/Destructible';
import { clamp, damp, dampAngle, wrapAngle } from '../engine/MathUtil';
import { VehicleWeapons } from './VehicleWeapons';

const MAX_SPEED = 42;      // m/s (~150 km/h)
const BOOST_SPEED = 64;    // m/s (~230 km/h)
const CIRCLES = [-1.6, 0, 1.6];
const RADIUS = 1.12;

/** Arcade-drift spy-car: throttle, reverse, handbrake drift, suspension, afterburner, gadgets. */
export class SpyCar {
  readonly model = new CarModel();
  /** False in operations without the car (hidden, never updated). */
  enabled = true;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  private yawRate = 0;
  private vy = 0;
  speed = 0;          // signed forward speed
  private steer = 0;
  private pitch = 0;
  private roll = 0;
  private wheelSpin = 0;
  health = 300;
  readonly maxHealth = 300;
  boost = 1;
  boosting = false;
  private boostRegenDelay = 0;
  occupied = false;
  combat = false;
  private combatT = 0;
  hoodView = false;
  private camYawOff = 0;
  private camIdle = 0;
  private lastSafe = new THREE.Vector3();
  private lastSafeYaw = 0;
  private safeT = 0;
  readonly weapons: VehicleWeapons;
  shake = 0;
  private prevSpeed = 0;
  throttle = 0;
  handbrake = false;
  private touched: Collider[] = [];
  /** Remote summon: waypoints the empty car drives itself along (null = parked). */
  autopilot: THREE.Vector3[] | null = null;
  private apIdx = 0;
  private apStuckT = 0;
  private apReverseT = 0;
  private apProgressT = 0;
  /** Waypoint index from which the route has to smash the sealed gate (boost up to it). */
  apGateIdx = -1;
  /** Called instead of the default toast when an autopilot run parks (Vera at the wheel). */
  onArrive: (() => void) | null = null;

  constructor(private game: Game) {
    game.scene.add(this.model.root);
    this.weapons = new VehicleWeapons(game, this);
    const s = game.level.carStart;
    this.place(s.pos, s.yaw);
  }

  place(p: THREE.Vector3, yaw: number): void {
    this.pos.copy(p);
    this.yaw = yaw;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.lastSafe.copy(p); this.lastSafeYaw = yaw;
    this.sync();
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right(out = new THREE.Vector3()): THREE.Vector3 { return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }
  /** Local (x right, y up, z back) → world. */
  local(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, y, z).applyQuaternion(this.model.body.getWorldQuaternion(_q)).add(this.model.body.getWorldPosition(_p));
  }

  damage(n: number, _from?: THREE.Vector3): void {
    if (this.health <= 0) return;
    this.health = Math.max(0, this.health - n);
    this.shake = Math.min(1, this.shake + n / 25);
    if (this.occupied) this.game.hud.flashDamage();
  }

  setCombat(on: boolean): void {
    if (on === this.combat) return;
    this.combat = on;
    this.game.sound.podDeploy();
  }

  update(dt: number, drive: boolean): void {
    const g = this.game, inp = g.input;
    let throttle = 0, steerIn = 0;
    this.handbrake = false;
    let wantBoost = false;
    if (drive) this.autopilot = null;
    else if (this.autopilot) {
      const ap = this.steerAutopilot(dt);
      throttle = ap.throttle; steerIn = ap.steer; wantBoost = ap.boost; this.handbrake = ap.brake;
    }
    if (drive) {
      if (inp.isDown('KeyW') || inp.isDown('ArrowUp')) throttle += 1;
      if (inp.isDown('KeyS') || inp.isDown('ArrowDown')) throttle -= 1;
      if (inp.isDown('KeyA') || inp.isDown('ArrowLeft')) steerIn += 1;
      if (inp.isDown('KeyD') || inp.isDown('ArrowRight')) steerIn -= 1;
      this.handbrake = inp.isDown('Space');
      wantBoost = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
      if (inp.wasPressed('Tab') || inp.mouseWasPressed(2)) this.setCombat(!this.combat);
      if (inp.wasPressed('KeyV')) this.hoodView = !this.hoodView;
    }
    this.throttle = throttle;
    const fwd = this.forward(_f), right = this.right(_r);
    let vF = this.vel.dot(fwd), vR = this.vel.dot(right);

    // afterburner
    this.boosting = wantBoost && this.boost > 0.02 && throttle >= 0;
    if (this.boosting) { this.boost = Math.max(0, this.boost - dt * 0.22); this.boostRegenDelay = 1.2; }
    else { this.boostRegenDelay -= dt; if (this.boostRegenDelay <= 0) this.boost = Math.min(1, this.boost + dt * 0.1); }

    const grounded = this.vy === 0;
    if (grounded) {
      const top = this.boosting ? BOOST_SPEED : MAX_SPEED;
      if (this.boosting) vF += 38 * dt * (1 - Math.max(0, vF) / BOOST_SPEED);
      if (throttle > 0) {
        vF += (vF < 0 ? 30 : 20) * throttle * dt * Math.max(0, 1 - Math.max(0, vF) / top);
      } else if (throttle < 0) {
        if (vF > 1) vF -= 32 * dt;                 // brake
        else vF = Math.max(-13, vF - 12 * dt);      // reverse
      } else {
        vF -= Math.sign(vF) * Math.min(Math.abs(vF), (2.2 + Math.abs(vF) * 0.04) * dt);
      }
      if (this.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt);
      if (vF > top) vF = damp(vF, top, 1.5, dt);
      // lateral grip – handbrake & high speed loosen it for drifts
      const grip = this.handbrake ? 1.4 : 8.5 - Math.min(3, Math.abs(vF) / 20);
      vR *= Math.exp(-grip * dt);
      // steering
      this.steer = damp(this.steer, steerIn, 8, dt);
      const sf = clamp(Math.abs(vF) / 6, 0, 1) / (1 + Math.abs(vF) / 38);
      const target = this.steer * 2.5 * sf * Math.sign(vF) * (this.handbrake ? 1.55 : 1);
      this.yawRate = damp(this.yawRate, target, this.handbrake ? 5 : 9, dt);
    } else {
      this.yawRate *= 0.98;
    }
    this.yaw += this.yawRate * dt;
    const nf = this.forward(_f), nr = this.right(_r);
    this.vel.copy(nf).multiplyScalar(vF).addScaledVector(nr, vR);
    this.speed = vF;

    // integrate + collide
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    this.touched.length = 0;
    let pushX = 0, pushZ = 0;
    for (let it = 0; it < 2; it++) {
      for (const off of CIRCLES) {
        const cx = nx + nf.x * off, cz = nz + nf.z * off;
        const [rx, rz] = g.world.resolveCircle(cx, cz, RADIUS, this.pos.y + 0.45, this.pos.y + 1.4, (c) => this.filterHit(c), this.touched);
        nx += rx - cx; nz += rz - cz; pushX += rx - cx; pushZ += rz - cz;
      }
    }
    const pl = Math.hypot(pushX, pushZ);
    if (pl > 1e-4) {
      const nX = pushX / pl, nZ = pushZ / pl;
      const vn = this.vel.x * nX + this.vel.z * nZ;
      if (vn < 0) {
        this.vel.x -= nX * vn * 1.25; this.vel.z -= nZ * vn * 1.25;
        this.vel.multiplyScalar(0.92);
        const impact = -vn;
        if (impact > 7) {
          this.damage((impact - 7) * 1.6);
          g.sound.crash(this.pos, impact / 30);
          g.particles.sparks(this.pos.clone().add(new THREE.Vector3(-nX * 2, 0.6, -nZ * 2)), 16, 0xffc070, 7);
          this.shake = Math.min(1, this.shake + impact / 30);
          g.noise.emit(this.pos, 30, 'impact', true);
        }
      }
      this.speed = this.vel.dot(this.forward(_f));
    }
    this.pos.x = nx; this.pos.z = nz;

    // ground / falling into the chasm
    const gh = g.world.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.8, 0.6);
    if (gh > -Infinity && this.pos.y <= gh + 0.05 && this.vy <= 0) {
      if (this.vy < -8) { g.sound.crash(this.pos, 0.6); this.damage(-this.vy); }
      this.pos.y = gh; this.vy = 0;
    } else if (gh > -Infinity && this.pos.y - gh < 0.6 && this.vy <= 0) {
      this.pos.y = gh; this.vy = 0;
    } else {
      this.vy -= 22 * dt;
      this.pos.y += this.vy * dt;
      if (this.vy === 0) this.vy = -0.01;
    }
    if (this.pos.y < -30) {
      this.damage(40);
      this.place(this.lastSafe, this.lastSafeYaw);
      this.vy = 0;
      g.hud.toast('Spy-Car recovered from the chasm (hull damaged)');
    }
    this.safeT += dt;
    if (this.vy === 0 && this.safeT > 1 && Math.abs(this.speed) < 30) {
      this.safeT = 0;
      if (g.distToRoad(this.pos) < 5) { this.lastSafe.copy(this.pos); this.lastSafeYaw = this.yaw; }
    }

    // suspension visuals
    const accel = (this.speed - this.prevSpeed) / Math.max(dt, 1e-4);
    this.prevSpeed = this.speed;
    this.pitch = damp(this.pitch, clamp(accel * 0.006, -0.08, 0.08), 6, dt);
    this.roll = damp(this.roll, clamp(-this.yawRate * this.speed * 0.006 + vR * 0.01, -0.12, 0.12), 6, dt);
    this.wheelSpin += (this.speed / 0.42) * dt;
    this.shake = Math.max(0, this.shake - dt * 2);

    // skid marks & tyre smoke
    const slip = Math.abs(vR);
    if (this.vy === 0 && (slip > 3.5 || (this.handbrake && Math.abs(this.speed) > 6))) {
      for (const sx of [-0.98, 0.98]) {
        const w = this.local(sx, 0, 1.55, _t);
        g.particles.skid(w.x, this.pos.y, w.z, this.yaw, Math.min(1, slip / 10));
        if (Math.random() < 0.35) g.particles.puff(w, 1, 0x999999, 0.6, 1, 1);
      }
    }
    // exhaust
    const nozzle = this.local(this.model.nozzle.x, this.model.nozzle.y, this.model.nozzle.z + 0.1, _t);
    const back = this.forward(_f).multiplyScalar(-1);
    if (this.boosting) {
      for (let i = 0; i < 3; i++) g.particles.flame(nozzle, back.clone().multiplyScalar(14).add(this.vel), i ? 0x3a8cff : 0xbfe4ff, 0.9, 0.22);
    } else if (this.occupied && Math.random() < 0.5) {
      g.particles.flame(nozzle, back.clone().multiplyScalar(4).add(this.vel), 0xff3a2a, 0.35, 0.12);
    }
    this.model.turbineCore.color.setHex(this.boosting ? 0x6ad0ff : this.occupied ? 0xff2a3a : 0x330808);
    this.model.brakeMat.color.setHex(throttle < 0 || this.handbrake ? 0xff1020 : this.occupied ? 0x880008 : 0x220002);
    const lit = this.occupied || !!this.autopilot;
    this.model.headlight.intensity = lit ? 140 : 0;
    for (const g of this.model.glows) g.visible = lit;
    for (const g of this.model.tailGlows) (g.material as THREE.SpriteMaterial).opacity = throttle < 0 || this.handbrake ? 1 : this.occupied ? 0.5 : 0.1;
    (this.model.underglow.material as THREE.MeshBasicMaterial).opacity = this.occupied ? 0.35 + (this.boosting ? 0.25 : 0) : 0.12;

    // combat pods / cannons animation
    this.combatT = damp(this.combatT, this.combat ? 1 : 0, 6, dt);
    this.model.cannons.position.y = 0.72 + this.combatT * 0.32;
    this.model.cannons.visible = this.combatT > 0.05;
    for (const [i, pod] of this.model.pods.entries()) {
      pod.position.y = 1.08 + this.combatT * 0.3;
      pod.position.x = (i ? 1 : -1) * (0.45 + this.combatT * 0.25);
    }
    this.weapons.update(dt, drive);
    const heard = this.occupied ? 1 : this.autopilot ? clamp(1 - this.pos.distanceTo(g.player.pos) / 120, 0, 1) * 0.8 : 0;
    g.sound.setEngine(heard > 0, clamp(Math.abs(this.speed) / BOOST_SPEED, 0, 1), Math.abs(throttle), this.boosting, heard);
    this.sync();
  }

  /** Start driving the empty car along `route`; `gateIdx` marks the waypoint just past a sealed gate. */
  summon(route: THREE.Vector3[], gateIdx: number): void {
    this.autopilot = route;
    this.apIdx = 0; this.apStuckT = 0; this.apReverseT = 0; this.apProgressT = 0;
    this.apGateIdx = gateIdx;
    this.setCombat(false);
  }

  /** Simple pure-pursuit driver: steer at the next waypoint, brake for corners and the stop. */
  private steerAutopilot(dt: number): { throttle: number; steer: number; boost: boolean; brake: boolean } {
    const r = this.autopilot!;
    const g = this.game;
    let wp = r[this.apIdx];
    const reach = Math.max(5, Math.abs(this.speed) * 0.35);
    while (this.apIdx < r.length - 1 && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < reach) {
      this.apIdx++; wp = r[this.apIdx]; this.apProgressT = 0;
    }
    const last = this.apIdx === r.length - 1;
    const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    // remaining path length → speed we can still stop from
    let remain = d;
    for (let i = this.apIdx; i < r.length - 1; i++) remain += r[i].distanceTo(r[i + 1]);
    if (last && d < 3.5 && Math.abs(this.speed) < 1.5) {
      this.autopilot = null;
      if (this.onArrive) { const f = this.onArrive; this.onArrive = null; f(); }
      else { g.hud.toast('Spy-Car: autopilot parked – [F] to get in'); g.sound.objective(); }
      return { throttle: 0, steer: 0, boost: false, brake: true };
    }
    const err = wrapAngle(Math.atan2(-dx, -dz) - this.yaw);
    // stuck against something: back off for a moment, then try again
    this.apProgressT += dt;
    if (this.apReverseT > 0) {
      this.apReverseT -= dt;
      return { throttle: -1, steer: -Math.sign(err), boost: false, brake: false };
    }
    if (Math.abs(this.speed) < 2 && d > 4) this.apStuckT += dt; else this.apStuckT = 0;
    if (this.apStuckT > 1.2) { this.apStuckT = 0; this.apReverseT = 1.4; }
    if (this.apProgressT > 14) {
      // hopelessly wedged: hop to the waypoint (off-screen recovery)
      this.place(wp.clone(), Math.atan2(-(r[Math.min(this.apIdx + 1, r.length - 1)].x - wp.x), -(r[Math.min(this.apIdx + 1, r.length - 1)].z - wp.z)) || this.yaw);
      this.apProgressT = 0;
    }
    const ramming = this.apGateIdx >= 0 && this.apIdx <= this.apGateIdx && g.level.gate.enabled && !g.level.gate.destroyed;
    const corner = Math.abs(err);
    let vt = Math.min(MAX_SPEED, Math.sqrt(2 * 18 * Math.max(0, remain - 2)) + 1.5);
    if (corner > 0.35) vt = Math.min(vt, Math.max(7, 30 * (1 - corner / 1.6)));
    let boost = false;
    if (ramming) {
      const toGate = Math.hypot(g.level.gate.center.x - this.pos.x, g.level.gate.center.z - this.pos.z);
      if (toGate < 140 && corner < 0.25) { vt = BOOST_SPEED; boost = true; }
    }
    const throttle = this.speed < vt - 1 ? 1 : this.speed > vt + 2 ? -1 : 0;
    return { throttle, steer: clamp(err * 2.2, -1, 1), boost: boost && throttle > 0, brake: last && d < 6 && this.speed > 4 };
  }

  private filterHit(c: Collider): boolean {
    if (c.tag === 'ground') return true;
    if (c.ref instanceof Destructible) {
      const d = c.ref;
      const s = Math.abs(this.speed);
      if (s >= d.ramSpeed || (this.boosting && s >= d.ramSpeed * 0.8)) {
        d.destroy(this.game.world, this.game.particles, this.game.sound);
        this.vel.multiplyScalar(d.kind === 'gate' ? 0.7 : 0.88);
        this.damage(d.kind === 'gate' ? 25 : 6);
        this.shake = 1;
        this.game.hud.flashWhite(0.25);
        this.game.stats.barricadesSmashed++;
        return false;
      }
    }
    return true;
  }

  sync(): void {
    const m = this.model;
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.yaw;
    m.body.position.y = 0.05 + Math.sin(this.game.time * 30) * 0.004 * Math.min(1, Math.abs(this.speed) / 20);
    m.body.rotation.set(this.pitch, 0, this.roll);
    for (const w of m.wheels) w.rotation.x = -this.wheelSpin;
    for (const p of m.steerPivots) p.rotation.y = this.steer * 0.45;
    m.driver.root.visible = this.occupied && !this.hoodView;
  }

  /** Chase / hood camera. `blend` 0..1 used for the enter-vehicle transition. */
  applyCamera(cam: THREE.PerspectiveCamera, dt: number, mdx: number): void {
    const fwd = this.forward(_f);
    if (Math.abs(mdx) > 0.5) { this.camYawOff = clamp(this.camYawOff - mdx * 0.003, -2.6, 2.6); this.camIdle = 0; }
    else { this.camIdle += dt; if (this.camIdle > 1.2) this.camYawOff = damp(this.camYawOff, 0, 3, dt); }
    const fovTarget = 72 + (this.boosting ? 20 : 0) + Math.min(8, Math.abs(this.speed) * 0.12);
    cam.fov = damp(cam.fov, fovTarget, 4, dt);
    cam.updateProjectionMatrix();
    const sh = this.shake * 0.12;
    if (this.hoodView) {
      const p = this.local(-0.35, 1.25, 0.3, _t);
      cam.position.copy(p);
      cam.rotation.set(-0.04 + this.pitch, this.yaw + this.camYawOff * 0.5, this.roll, 'YXZ');
    } else {
      const yaw = this.yaw + this.camYawOff;
      const dist = 7.2 + Math.min(3, Math.abs(this.speed) * 0.05);
      const desired = _d.set(this.pos.x + Math.sin(yaw) * dist, this.pos.y + 2.7, this.pos.z + Math.cos(yaw) * dist);
      // keep the camera out of walls
      const from = _p.set(this.pos.x, this.pos.y + 1.6, this.pos.z);
      const dir = _q2.subVectors(desired, from);
      const len = dir.length(); dir.divideScalar(len);
      const hit = this.game.world.raycast(from.x, from.y, from.z, dir.x, dir.y, dir.z, len, 'vision');
      if (hit && hit.collider.tag !== 'ground') desired.copy(from).addScaledVector(dir, Math.max(1.5, hit.t - 0.4));
      cam.position.lerp(desired, 1 - Math.exp(-10 * dt));
      cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh;
      const look = _t.set(this.pos.x + fwd.x * 4, this.pos.y + 1.1, this.pos.z + fwd.z * 4);
      cam.lookAt(look);
    }
    void dampAngle;
  }

  /** Find a safe spot beside the car to get out (no walls, solid ground). */
  findExit(): THREE.Vector3 | null {
    const w = this.game.world;
    const opts: [number, number][] = [[-2.3, 0], [2.3, 0], [0, 4.2], [0, -4.2], [-2.3, 2], [2.3, -2]];
    for (const [x, z] of opts) {
      const p = this.local(x, 0, z, new THREE.Vector3());
      const gh = w.groundHeight(p.x, p.z, this.pos.y + 1.0, 0.3);
      if (gh === -Infinity || Math.abs(gh - this.pos.y) > 1.2) continue;
      p.y = gh;
      if (w.overlapsCircle(p.x, p.z, 0.4, p.y + 0.1, p.y + 1.75)) continue;
      // line from car to exit must be clear (no exiting through a wall)
      if (!w.lineClear(this.pos.x, this.pos.y + 1, this.pos.z, p.x, p.y + 1, p.z, 'any')) continue;
      return p;
    }
    return null;
  }
}

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _q2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
void CollisionWorld;
