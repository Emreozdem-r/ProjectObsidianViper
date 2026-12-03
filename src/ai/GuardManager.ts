import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { Guard, GuardState } from './Guard';
import { SecurityCamera } from './SecurityCamera';
import { clamp, rand } from '../engine/MathUtil';
import { raySphere, rayCylinder } from '../engine/Physics';
import type { WeaponProfile } from './Weapons';

export interface ShotHit { guard: Guard | null; head: boolean; t: number; }

/** Owns every guard and camera; resolves combat, alerts and squad coordination. */
export class GuardManager {
  readonly list: Guard[] = [];
  readonly cameras: SecurityCamera[] = [];
  lockdown = false;
  private stingerCd = 0;
  private huntT = 0;

  constructor(private game: Game) {
    for (const s of game.level.guards) this.list.push(new Guard(game, s));
    for (const c of game.level.cameras) this.cameras.push(new SecurityCamera(game, c));
  }

  update(dt: number): void {
    const g = this.game;
    this.stingerCd -= dt;
    // hearing
    for (const e of g.noise.events) {
      for (const gd of this.list) {
        if (!gd.conscious) continue;
        const d = gd.pos.distanceTo(e.pos);
        if (d > e.radius) continue;
        let r = e.radius;
        if (!g.world.lineClear(e.pos.x, e.pos.y + 0.5, e.pos.z, gd.pos.x, gd.pos.y + 1.6, gd.pos.z, 'vision')) r *= 0.55;
        if (d <= r) gd.hear(e, d);
      }
    }
    for (const gd of this.list) gd.update(dt);
    for (const c of this.cameras) c.update(dt);
    if (this.lockdown) {
      this.huntT -= dt;
      if (this.huntT <= 0) {
        this.huntT = 4;
        for (const gd of this.list) if (gd.conscious && gd.state !== GuardState.COMBAT) gd.goAlert(this.huntPoint(gd), 999);
      }
    }
    // run-over by the spy-car
    const car = g.car;
    if (car && Math.abs(car.speed) > 6) {
      for (const gd of this.list) {
        if (!gd.alive) continue;
        if (gd.pos.distanceTo(car.pos) < 2.3) {
          gd.die();
          g.particles.puff(gd.pos.clone().setY(gd.pos.y + 1), 6, 0x441111, 0.5, 2, 0.8);
          g.sound.punch(gd.pos);
          if (!this.lockdown) g.noise.emit(gd.pos, 20, 'fight');
        }
      }
    }
  }

  /** Player hunting target during lockdown: the player's position with some spread. */
  huntPoint(gd: Guard): THREE.Vector3 {
    const p = this.game.playerFeet().clone();
    const d = gd.pos.distanceTo(p);
    const spread = clamp(d * 0.15, 1, 10);
    p.x += rand(-spread, spread); p.z += rand(-spread, spread);
    return p;
  }

  /** Called when a guard first enters COMBAT. */
  onGuardEngaged(gd: Guard, reason: string): void {
    const g = this.game;
    if (g.disguise.disguised && !g.disguise.compromised && !this.lockdown) {
      g.disguise.compromised = true;
      g.hud.toast('Disguise COMPROMISED – find a new uniform');
    }
    if (this.stingerCd <= 0) { g.sound.alertStinger(); this.stingerCd = 6; }
    if (reason !== 'radio') g.stats.timesSpotted++;
    // radio nearby guards
    for (const o of this.list) {
      if (o === gd || !o.conscious) continue;
      const d = o.pos.distanceTo(gd.pos);
      if (d < 28 && Math.abs(o.pos.y - gd.pos.y) < 4) {
        o.lastSeen.copy(gd.lastSeen);
        if (d < 14) o.enterCombat('radio'); else o.goAlert(gd.lastSeen, 25);
      }
    }
  }

  onBodyFound(body: Guard, finder: Guard): void {
    const g = this.game;
    g.stats.bodiesFound++;
    g.hud.toast(`${finder.name} found a body! Guards are searching.`);
    g.sound.alertStinger();
    for (const o of this.list) {
      if (!o.conscious) continue;
      if (o.pos.distanceTo(body.pos) < 32 && Math.abs(o.pos.y - body.pos.y) < 4) o.goAlert(body.pos, 28);
    }
  }

  onCameraAlert(cam: SecurityCamera, where: THREE.Vector3): void {
    const g = this.game;
    g.hud.toast('Security camera spotted you! Guards dispatched.');
    g.sound.alertStinger();
    g.stats.timesSpotted++;
    if (g.disguise.disguised && !g.disguise.compromised) { g.disguise.compromised = true; g.hud.toast('Disguise COMPROMISED'); }
    const sorted = this.list.filter((o) => o.conscious).sort((a, b) => a.pos.distanceTo(where) - b.pos.distanceTo(where));
    for (const o of sorted.slice(0, 3)) o.goAlert(where, 25);
    void cam;
  }

  /** Guards push each other apart. */
  separate(self: Guard, x: number, z: number): [number, number] {
    for (const o of this.list) {
      if (o === self || !o.alive) continue;
      const dx = x - o.pos.x, dz = z - o.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.49 && d2 > 1e-6 && Math.abs(o.pos.y - self.pos.y) < 1.5) {
        const d = Math.sqrt(d2), push = (0.7 - d) * 0.5;
        x += (dx / d) * push; z += (dz / d) * push;
      }
    }
    return [x, z];
  }

  /** Push a circle (player) out of standing guards. */
  blockCircle(x: number, z: number, r: number, y0: number, y1: number): [number, number] {
    for (const o of this.list) {
      if (!o.alive) continue;
      if (o.pos.y > y1 || o.pos.y + 1.8 < y0) continue;
      const dx = x - o.pos.x, dz = z - o.pos.z;
      const rr = r + 0.33;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        x = o.pos.x + (dx / d) * rr; z = o.pos.z + (dz / d) * rr;
      }
    }
    return [x, z];
  }

  findCover(gd: Guard, threat: THREE.Vector3): THREE.Vector3 | null {
    const w = this.game.world;
    let best: THREE.Vector3 | null = null, bd = 9;
    for (const c of this.game.level.coverPoints) {
      if (Math.abs(c.y - gd.pos.y) > 1) continue;
      const d = c.distanceTo(gd.pos);
      if (d > bd) continue;
      if (c.distanceTo(threat) < 6) continue;
      // cover blocks a crouched line but allows standing peek
      const blocked = !w.lineClear(c.x, c.y + 0.8, c.z, threat.x, threat.y + 1.2, threat.z, 'bullet');
      if (!blocked) continue;
      best = c; bd = d;
    }
    return best;
  }

  /**
   * Enemy fire at the player (on foot or in the car). Every round is a real ray with a
   * random cone deviation, tested against the player's capsule – so bullets spray around
   * you, accuracy improves the longer a shooter tracks you, and moving / crouching helps.
   */
  fireAtPlayer(from: THREE.Vector3, W: WeaponProfile, settle: number, shooterPos: THREE.Vector3): void {
    const g = this.game;
    const P = g.playerInfo;
    if (!P.active) return;
    g.sound.loudShot(shooterPos, W.loud);
    g.noise.emit(shooterPos, 40, 'gunshot', false);
    const aim = _b.copy(P.chest);
    aim.y += rand(-0.45, 0.35);
    const d0 = from.distanceTo(aim);
    g.particles.muzzle(_c.subVectors(aim, from).normalize().multiplyScalar(0.25).add(from), 0xffb050, W.pellets > 1 ? 0.9 : 0.6);
    let spread = W.spread * (1.9 - 1.2 * settle);
    spread *= 1 + Math.min(P.speed, 9) * 0.07;
    if (P.crouch) spread *= 0.85;
    if (d0 > W.range) spread *= 1 + (d0 - W.range) / W.range;
    if (!P.inCar && g.player.health < 35) spread *= 1.35; // breathing room when nearly dead
    if (g.particles.smokeBlocks(from, aim)) spread *= 3;
    const base = _c.subVectors(aim, from).normalize();
    // orthonormal basis around the aim direction
    const up = Math.abs(base.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(base, up).normalize();
    const v = new THREE.Vector3().crossVectors(u, base).normalize();
    let hits = 0;
    for (let i = 0; i < W.pellets; i++) {
      // gaussian-ish cone (sum of two uniforms) so most rounds land near, some go wide
      const r = spread * (Math.random() + Math.random()) * 0.75;
      const a = Math.random() * Math.PI * 2;
      const dir = base.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
      const maxT = d0 + 40;
      const wh = g.world.raycast(from.x, from.y, from.z, dir.x, dir.y, dir.z, maxT, 'bullet');
      const tw = wh ? wh.t : maxT;
      let tp = -1;
      let hitY = 0;
      if (P.inCar) {
        tp = raySphere(from.x, from.y, from.z, dir.x, dir.y, dir.z, g.car.pos.x, g.car.pos.y + 0.8, g.car.pos.z, 1.9);
      } else {
        const lean = g.player.leanOffset;
        const top = g.player.pos.y + g.player.height;
        tp = rayCylinder(from.x, from.y, from.z, dir.x, dir.y, dir.z, g.player.pos.x + lean.x * 0.5, g.player.pos.z + lean.z * 0.5, g.player.pos.y, top, 0.3);
        hitY = from.y + dir.y * tp;
      }
      let end: THREE.Vector3;
      if (tp >= 0 && tp < tw) {
        end = from.clone().addScaledVector(dir, tp);
        let dmg = rand(W.dmg[0], W.dmg[1]);
        if (W.pellets > 1) dmg *= Math.max(0.3, 1 - d0 / (W.range * 2));
        if (P.inCar) g.car.damage(dmg * 0.45, shooterPos);
        else {
          const top = g.player.pos.y + g.player.height;
          if (hitY > top - 0.28) dmg *= 1.5; else if (hitY < g.player.pos.y + 0.8) dmg *= 0.7;
          g.player.damage(dmg, shooterPos);
        }
        hits++;
      } else {
        end = from.clone().addScaledVector(dir, Math.min(tw, d0 + 25));
        if (wh) { g.particles.sparks(end, 3, 0xffd090, 3); g.particles.puff(end, 1, 0x888888, 0.15, 0.5, 0.4); }
        // near miss: whizz past the head
        const toHead = _a.subVectors(P.head, from);
        const t = Math.max(0, toHead.dot(dir));
        const miss = from.clone().addScaledVector(dir, t).distanceTo(P.head);
        if (miss < 1.6 && t < tw && i === 0) g.sound.bulletWhizz(P.head.clone().addScaledVector(dir, 2));
      }
      if (i < 3) g.particles.tracer(from, end, W.tracer);
    }
    if (hits && !P.inCar) g.hud.flashDamage();
  }

  /** Raycast against guard bodies – used by player weapons. */
  rayGuards(o: THREE.Vector3, d: THREE.Vector3, maxT: number, includeBodies = false): ShotHit {
    let best: ShotHit = { guard: null, head: false, t: maxT };
    for (const gd of this.list) {
      if (gd.hidden) continue;
      if (!gd.alive && !includeBodies) continue;
      if (gd.isBody) {
        const t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, gd.pos.x, gd.pos.y + 0.25, gd.pos.z, 0.6);
        if (t >= 0 && t < best.t) best = { guard: gd, head: false, t };
        continue;
      }
      const hy = gd.pos.y + 1.78;
      const th = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, gd.pos.x, hy, gd.pos.z, 0.16);
      if (th >= 0 && th < best.t) best = { guard: gd, head: true, t: th };
      const tb = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, gd.pos.x, gd.pos.z, gd.pos.y, gd.pos.y + 1.6, 0.3);
      if (tb >= 0 && tb < best.t) best = { guard: gd, head: false, t: tb };
    }
    return best;
  }

  /** Watch sonar blips relative to the player (x right, y forward). */
  blips(): { x: number; y: number; hostile: boolean }[] {
    const g = this.game;
    const p = g.playerFeet();
    const yaw = g.player.yaw;
    const out: { x: number; y: number; hostile: boolean }[] = [];
    for (const gd of this.list) {
      if (!gd.alive) continue;
      const dx = gd.pos.x - p.x, dz = gd.pos.z - p.z;
      if (dx * dx + dz * dz > 40 * 40) continue;
      // rotate into view space: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      out.push({ x: dx * rx + dz * rz, y: dx * fx + dz * fz, hostile: gd.state >= GuardState.ALERT });
    }
    return out;
  }

  setHighlight(on: boolean): void {
    for (const gd of this.list) gd.rig.setHighlight(on && gd.alive, gd.enforcer ? 0xffffff : gd.state >= GuardState.ALERT ? 0xff3030 : 0xffc22a);
  }

  /** Strongest guards' suspicion arcs for the HUD. */
  arcs(): { angle: number; level: number }[] {
    const g = this.game;
    const p = g.playerFeet();
    const yaw = g.inCar ? g.car.yaw : g.player.yaw;
    const out: { angle: number; level: number }[] = [];
    for (const gd of this.list) {
      if (!gd.conscious) continue;
      const lvl = gd.state === GuardState.COMBAT ? 1 : gd.suspicion;
      if (lvl < 0.03) continue;
      const a = Math.atan2(gd.pos.x - p.x, gd.pos.z - p.z); // world angle of direction
      // view forward angle: atan2(-sin yaw, -cos yaw)
      const fa = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
      let rel = fa - a; // positive = to the right on screen
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      out.push({ angle: rel, level: lvl });
    }
    for (const c of this.cameras) {
      if (c.suspicion < 0.03) continue;
      const a = Math.atan2(c.pos.x - p.x, c.pos.z - p.z);
      const fa = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
      let rel = fa - a; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      out.push({ angle: rel, level: c.suspicion });
    }
    return out;
  }

  get anyCombat(): boolean { return this.list.some((g) => g.conscious && g.state === GuardState.COMBAT); }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
