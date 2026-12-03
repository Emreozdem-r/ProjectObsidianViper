import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { Humanoid } from './Humanoid';
import { raySphere } from '../engine/Physics';
import { clamp, rand, wrapAngle, yawTo } from '../engine/MathUtil';
import type { Destructible } from '../world/Destructible';
import { WEAPONS } from './Weapons';

/** Anything the spy-car can lock on to. */
export interface Target {
  pos: THREE.Vector3; alive: boolean; radius: number; kind: 'jeep' | 'turret' | 'barricade';
  damage(n: number): void;
}

const darkOlive = new THREE.MeshStandardMaterial({ color: 0x2c3326, roughness: 0.7, metalness: 0.3 });
const black = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.8 });
const gunMat = new THREE.MeshStandardMaterial({ color: 0x151618, metalness: 0.8, roughness: 0.35 });

/** Syndicate interceptor jeep with a roof gunner. Chases along the coast road. */
export class Interceptor implements Target {
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw: number;
  speed = 0;
  hp = 90;
  alive = true;
  radius = 1.8;
  kind = 'jeep' as const;
  spinT = 0;
  empT = 0;
  private fireT = rand(0.5, 1.5);
  private burst = 0;
  private gunner = new Humanoid('guard', { armed: true });
  private gunPivot = new THREE.Group();
  private bar: THREE.MeshBasicMaterial[] = [];
  private wheels: THREE.Mesh[] = [];
  active = false;

  constructor(private game: Game, p: THREE.Vector3, yaw: number) {
    this.pos.copy(p); this.yaw = yaw;
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 4.4), darkOlive); body.position.y = 0.9; this.root.add(body);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.3, 1.4), darkOlive); hood.position.set(0, 1.45, -1.4); this.root.add(hood);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.6, 0.06), new THREE.MeshStandardMaterial({ color: 0x223040, metalness: 0.9, roughness: 0.1 }));
    ws.position.set(0, 1.85, -0.6); ws.rotation.x = -0.3; this.root.add(ws);
    const rb = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.08), black); rb.position.set(0, 2.5, 0.7); this.root.add(rb);
    for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.08), black); post.position.set(s * 0.95, 1.95, 0.7); this.root.add(post); }
    for (const s of [-1, 1]) {
      const m = new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff1010 : 0x1040ff });
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.2), m); l.position.set(s * 0.4, 2.6, 0.7); this.root.add(l);
      this.bar.push(m);
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.05), new THREE.MeshBasicMaterial({ color: 0xffeecc })); hl.position.set(s * 0.7, 1.1, -2.22); this.root.add(hl);
    }
    for (const [x, z] of [[-1.05, -1.4], [1.05, -1.4], [-1.05, 1.4], [1.05, 1.4]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.4, 14), black);
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.48, z); this.root.add(w); this.wheels.push(w);
    }
    this.gunPivot.position.set(0, 1.4, 0.9);
    this.gunner.root.scale.setScalar(0.95);
    this.gunPivot.add(this.gunner.root);
    const mg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 1.1), gunMat); mg.position.set(0, 1.25, -0.6); this.gunPivot.add(mg);
    this.root.add(this.gunPivot);
    game.scene.add(this.root);
    this.sync();
  }

  damage(n: number): void {
    if (!this.alive) return;
    this.hp -= n;
    this.game.particles.sparks(this.pos.clone().setY(this.pos.y + 1.4), 3);
    if (this.hp <= 0) {
      this.alive = false;
      this.game.explode(this.pos.clone().setY(this.pos.y + 1), 0, 0);
      this.game.stats.vehiclesDestroyed++;
      this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if (m && m.color) { /* char */ } });
      this.root.children.forEach((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh) mesh.material = black; });
      this.gunner.root.visible = false;
      this.root.rotation.z = rand(-0.4, 0.4);
    }
  }

  update(dt: number): void {
    const g = this.game;
    if (!this.alive) { this.speed *= Math.exp(-2 * dt); this.integrate(dt); if (Math.random() < 0.3) g.particles.puff(this.pos.clone().setY(this.pos.y + 1.6), 1, 0x222222, 1, 1.5, 2); return; }
    this.bar[0].color.setHex(Math.sin(g.time * 12) > 0 ? 0xff1010 : 0x220000);
    this.bar[1].color.setHex(Math.sin(g.time * 12) < 0 ? 0x1040ff : 0x000022);
    const P = g.playerInfo;
    if (this.empT > 0) { this.empT -= dt; this.speed *= Math.exp(-1.5 * dt); this.integrate(dt); return; }
    if (this.spinT > 0) {
      this.spinT -= dt; this.yaw += 7 * dt; this.speed *= Math.exp(-1.2 * dt);
      this.integrate(dt); return;
    }
    if (!this.active) { this.speed = 0; this.integrate(dt); this.aimAndFire(dt, P); return; }
    // steering target: player when close & visible, otherwise follow the road toward them
    const toP = P.feet.distanceTo(this.pos);
    let target: THREE.Vector3;
    if (toP < 55) {
      target = P.feet.clone();
      if (P.inCar) target.addScaledVector(g.car.vel, clamp(toP / 40, 0, 1));
    } else target = g.roadPointToward(this.pos, P.feet, 18);
    const want = yawTo(target.x - this.pos.x, target.z - this.pos.z);
    const diff = wrapAngle(want - this.yaw);
    this.yaw += clamp(diff, -1.6 * dt, 1.6 * dt);
    const pSpeed = P.inCar ? Math.abs(g.car.speed) : 0;
    let targetSpeed = toP > 25 ? 41 : Math.max(10, pSpeed + 4);
    if (!P.inCar && toP < 15) targetSpeed = 0;
    if (Math.abs(diff) > 1.2) targetSpeed = Math.min(targetSpeed, 14);
    this.speed += clamp(targetSpeed - this.speed, -18 * dt, 12 * dt);
    this.integrate(dt);
    this.aimAndFire(dt, P);
    // ramming
    if (P.inCar) {
      const car = g.car;
      const dx = this.pos.x - car.pos.x, dz = this.pos.z - car.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.4 && d > 0.01) {
        const nx = dx / d, nz = dz / d;
        const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(this.speed);
        const rel = (car.vel.x - fwd.x) * nx + (car.vel.z - fwd.z) * nz;
        this.pos.x += nx * (3.4 - d) * 0.6; this.pos.z += nz * (3.4 - d) * 0.6;
        car.pos.x -= nx * (3.4 - d) * 0.4; car.pos.z -= nz * (3.4 - d) * 0.4;
        if (rel > 3) {
          car.vel.addScaledVector(new THREE.Vector3(nx, 0, nz), -rel * 0.4);
          this.damage(rel * (car.boosting ? 4 : 2));
          car.damage(rel * 0.5);
          g.sound.crash(this.pos, rel / 20);
          this.speed *= 0.6;
        }
      }
    }
  }

  private aimAndFire(dt: number, P: Game['playerInfo']): void {
    const g = this.game;
    const d = this.pos.distanceTo(P.feet);
    const aim = yawTo(P.feet.x - this.pos.x, P.feet.z - this.pos.z) - this.yaw;
    this.gunPivot.rotation.y = aim;
    this.gunner.animate(dt, 0, 1, 'stand', g.time);
    this.fireT -= dt;
    if (this.fireT > 0 || d > 60 || !P.active) return;
    const W = WEAPONS.jeepMG;
    this.burst = this.burst > 0 ? this.burst - 1 : W.burst - 1;
    this.fireT = this.burst > 0 ? W.burstGap : rand(W.delay * 0.8, W.delay * 1.3);
    const from = this.pos.clone().setY(this.pos.y + 2.6);
    if (!g.world.lineClear(from.x, from.y, from.z, P.chest.x, P.chest.y, P.chest.z, 'bullet')) return;
    // bouncing on the road wrecks the gunner's aim
    g.guards.fireAtPlayer(from, W, clamp(0.6 - this.speed / 60, 0, 0.6), this.pos);
  }

  private integrate(dt: number): void {
    const g = this.game;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let nx = this.pos.x + fx * this.speed * dt, nz = this.pos.z + fz * this.speed * dt;
    const before = [nx, nz];
    for (const off of [-1.4, 1.4]) {
      const cx = nx + fx * off, cz = nz + fz * off;
      const [rx, rz] = g.world.resolveCircle(cx, cz, 1.15, this.pos.y + 0.5, this.pos.y + 1.6, (c) => c.tag !== 'ground');
      nx += rx - cx; nz += rz - cz;
    }
    if (Math.hypot(nx - before[0], nz - before[1]) > 0.02 && this.speed > 15) { this.speed *= 0.85; }
    for (const o of g.enemies.jeeps) {
      if (o === this) continue;
      const dx = nx - o.pos.x, dz = nz - o.pos.z, d = Math.hypot(dx, dz);
      if (d < 3.6 && d > 0.01) { nx += (dx / d) * (3.6 - d) * 0.5; nz += (dz / d) * (3.6 - d) * 0.5; }
    }
    this.pos.x = nx; this.pos.z = nz;
    const gh = g.world.groundHeight(nx, nz, this.pos.y + 0.8, 0.6);
    if (gh > -Infinity) this.pos.y = gh; else this.pos.y -= 15 * dt;
    if (this.pos.y < -30 && this.alive) { this.alive = false; g.stats.vehiclesDestroyed++; this.root.visible = false; }
    for (const w of this.wheels) w.rotation.x -= this.speed * dt / 0.48;
    this.sync();
  }

  private sync(): void {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
}

/** Roadside gun emplacement – wakes up at lockdown. */
export class Turret implements Target {
  readonly root = new THREE.Group();
  private head = new THREE.Group();
  readonly pos: THREE.Vector3;
  hp = 80;
  alive = true;
  radius = 1.6;
  kind = 'turret' as const;
  active = false;
  empT = 0;
  private fireT = 2;
  private burst = 0;
  private lamp: THREE.MeshBasicMaterial;

  constructor(private game: Game, p: THREE.Vector3) {
    this.pos = p.clone().setY(p.y + 1.6);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 1.4, 10), darkOlive); base.position.y = 0.7; this.root.add(base);
    const bags = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.35, 6, 14), new THREE.MeshStandardMaterial({ color: 0x5a5040, roughness: 1 }));
    bags.rotation.x = Math.PI / 2; bags.position.y = 0.35; this.root.add(bags);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), gunMat); this.head.add(dome);
    for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), gunMat); b.rotation.x = Math.PI / 2; b.position.set(s * 0.22, 0.25, -0.9); this.head.add(b); }
    this.lamp = new THREE.MeshBasicMaterial({ color: 0x220000 });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), this.lamp); eye.position.set(0, 0.45, -0.55); this.head.add(eye);
    this.head.position.y = 1.4;
    this.root.add(this.head);
    this.root.position.copy(p);
    game.scene.add(this.root);
    game.world.add({ cx: p.x, cz: p.z, hx: 1.3, hz: 1.3, minY: p.y, maxY: p.y + 1.4, ref: this });
  }

  damage(n: number): void {
    if (!this.alive) return;
    this.hp -= n;
    this.game.particles.sparks(this.pos, 3);
    if (this.hp <= 0) {
      this.alive = false;
      this.game.explode(this.pos, 0, 0);
      this.game.stats.turretsDestroyed++;
      this.head.rotation.x = 0.6;
      this.head.position.y = 1.1;
      this.lamp.color.setHex(0x000000);
    }
  }

  update(dt: number): void {
    const g = this.game;
    if (!this.alive || !this.active) return;
    if (this.empT > 0) { this.empT -= dt; this.lamp.color.setHex(0x2040ff); return; }
    const P = g.playerInfo;
    const d = this.pos.distanceTo(P.chest);
    this.lamp.color.setHex(d < 75 ? 0xff2020 : 0x550000);
    if (d > 75 || !P.active) return;
    const yaw = yawTo(P.chest.x - this.pos.x, P.chest.z - this.pos.z);
    this.head.rotation.y += wrapAngle(yaw - this.head.rotation.y) * Math.min(1, dt * 3);
    this.fireT -= dt;
    if (this.fireT > 0) return;
    const W = WEAPONS.turret;
    if (this.burst <= 0) this.burst = W.burst;
    this.burst--;
    this.fireT = this.burst > 0 ? W.burstGap : W.delay;
    const from = this.pos.clone().setY(this.pos.y + 0.3);
    if (!g.world.lineClear(from.x, from.y, from.z, P.chest.x, P.chest.y, P.chest.z, 'bullet')) return;
    g.guards.fireAtPlayer(from, W, 0.5, this.pos);
  }
}

class BarricadeTarget implements Target {
  kind = 'barricade' as const;
  radius = 2;
  constructor(private game: Game, readonly d: Destructible) {}
  get pos(): THREE.Vector3 { return this.d.center; }
  get alive(): boolean { return this.d.enabled && !this.d.destroyed; }
  damage(n: number): void { this.d.damage(n, this.game.world, this.game.particles, this.game.sound); }
}

/** Interceptors, turrets and destructible obstacles for the getaway. */
export class EnemyManager {
  readonly jeeps: Interceptor[] = [];
  readonly turrets: Turret[] = [];
  private barricades: BarricadeTarget[];
  private spawnedAhead = false;

  constructor(private game: Game) {
    for (const p of game.level.turrets) this.turrets.push(new Turret(game, p));
    this.barricades = game.level.destructibles.map((d) => new BarricadeTarget(game, d));
  }

  get all(): Target[] { return [...this.jeeps, ...this.turrets, ...this.barricades]; }

  /** Lockdown: turrets arm, two interceptors roll out of the courtyard. */
  activate(): void {
    for (const t of this.turrets) t.active = true;
    const sp = this.game.level.interceptorSpawns;
    for (const s of sp.slice(0, 2)) this.jeeps.push(new Interceptor(this.game, s.pos, s.yaw));
  }

  /** Bring extra interceptors into play (Operation III reinforcements). */
  spawnAt(list: { pos: THREE.Vector3; yaw: number }[]): void {
    for (const s of list) this.jeeps.push(new Interceptor(this.game, s.pos, s.yaw));
  }

  update(dt: number): void {
    const g = this.game;
    const P = g.playerInfo;
    for (const j of this.jeeps) {
      j.active = g.guards.lockdown && (P.inCar || j.pos.distanceTo(P.feet) > 20);
      j.update(dt);
    }
    for (const t of this.turrets) t.update(dt);
    if (g.missionId === 1 && g.guards.lockdown && !this.spawnedAhead && P.inCar && P.feet.z > 90) {
      this.spawnedAhead = true;
      for (const s of g.level.interceptorSpawns.slice(2)) this.jeeps.push(new Interceptor(g, s.pos, s.yaw));
      g.hud.toast('Interceptors closing in from the checkpoint!');
    }
  }

  lockTargets(from: THREE.Vector3, fwd: THREE.Vector3, range: number, cone: number, max: number): Target[] {
    const out: { t: Target; s: number }[] = [];
    const cosMax = Math.cos(cone);
    for (const t of this.all) {
      if (!t.alive) continue;
      if (t.kind === 'turret' && !(t as Turret).active) continue;
      const d = new THREE.Vector3().subVectors(t.pos, from);
      const len = d.length();
      if (len > range || len < 2) continue;
      d.divideScalar(len);
      const c = d.x * fwd.x + d.z * fwd.z;
      if (c < cosMax) continue;
      if (!this.game.world.lineClear(from.x, from.y + 1.2, from.z, t.pos.x, t.pos.y + 0.5, t.pos.z, 'bullet')
        && t.kind !== 'barricade') continue;
      out.push({ t, s: len * (2 - c) });
    }
    return out.sort((a, b) => a.s - b.s).slice(0, max).map((o) => o.t);
  }

  rayHit(o: THREE.Vector3, d: THREE.Vector3, maxT: number): { t: number; apply: (n: number) => void } | null {
    let best: { t: number; apply: (n: number) => void } | null = null;
    let bt = maxT;
    for (const t of [...this.jeeps, ...this.turrets]) {
      if (!t.alive) continue;
      const cy = t.kind === 'jeep' ? t.pos.y + 1.1 : t.pos.y;
      const tt = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, t.pos.x, cy, t.pos.z, t.radius);
      if (tt >= 0 && tt < bt) { bt = tt; best = { t: tt, apply: (n) => t.damage(n) }; }
    }
    return best;
  }

  /** Mines: spin out + EMP any interceptor rolling over it. */
  triggerMine(p: THREE.Vector3): boolean {
    let hit = false;
    for (const j of this.jeeps) {
      if (!j.alive) continue;
      if (j.pos.distanceTo(p) < 4.2) { j.spinT = 2.5; j.empT = 3.5; j.damage(25); hit = true; }
    }
    return hit;
  }

  emp(p: THREE.Vector3, r: number): void {
    for (const j of this.jeeps) if (j.alive && j.pos.distanceTo(p) < r) j.empT = 4;
    for (const t of this.turrets) if (t.alive && t.pos.distanceTo(p) < r) t.empT = 6;
  }

  splash(p: THREE.Vector3, r: number, dmg: number): void {
    for (const t of this.all) {
      if (!t.alive) continue;
      const d = t.pos.distanceTo(p);
      if (d < r + t.radius) t.damage(dmg * (1 - Math.min(1, d / (r + t.radius)) * 0.6));
    }
  }
}
