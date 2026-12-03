import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { Humanoid } from './Humanoid';
import type { GuardSpec } from '../world/LevelBuilder';
import { clamp, dampAngle, rand, wrapAngle, yawTo } from '../engine/MathUtil';
import type { NoiseEvent } from '../stealth/Noise';
import { ROLES, type RoleDef, type WeaponProfile } from './Weapons';

export enum GuardState { PATROL = 0, SUSPICIOUS = 1, ALERT = 2, COMBAT = 3 }
export enum Vital { OK, STUNNED, UNCONSCIOUS, DEAD }

const STATE_NAMES = ['PATROL', 'SUSPICIOUS', 'ALERT', 'COMBAT'];

function iconSprite(text: string, color: string, size = 0.5): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
  if (text === 'dot') { ctx.beginPath(); ctx.arc(32, 32, 12, 0, 7); ctx.fill(); }
  else ctx.fillText(text, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true }));
  s.scale.setScalar(size);
  return s;
}

/**
 * Patrolling guard with perception (vision cone + LOS + lighting + stance), hearing,
 * body discovery and a PATROL → SUSPICIOUS → ALERT → COMBAT state machine.
 */
export class Guard {
  readonly rig: Humanoid;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  private lookYaw = 0;
  state = GuardState.PATROL;
  vital = Vital.OK;
  hp = 100;
  suspicion = 0;
  seesPlayer = false;
  readonly lastSeen = new THREE.Vector3();
  private target = new THREE.Vector3();
  private hasTarget = false;
  private path: THREE.Vector3[] = [];
  private pathIdx = 0;
  private pathGoal = new THREE.Vector3(1e9, 0, 0);
  private repathT = 0;
  private patrolIdx = 0;
  private waitT = 0;
  private noticeT = 0;
  private searchT = 0;
  private lostT = 0;
  private fireT = rand(0.5, 1.2);
  private stunT = 0;
  private lookAroundT = rand(2, 5);
  private lookOffset = 0;
  private speed = 0;
  private bodyCheckT = rand(0, 0.3);
  private investigating = false;
  private coverTarget: THREE.Vector3 | null = null;
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  readonly home = new THREE.Vector3();
  readonly homeYaw: number;
  stripped = false;
  hidden = false;
  dragged = false;
  found = false;
  wasKilled = false;
  private icon: THREE.Sprite;
  private iconQ: THREE.Sprite;
  private dot: THREE.Sprite | null = null;
  readonly type: 'guard' | 'officer';
  readonly enforcer: boolean;
  readonly name: string;
  readonly spec: GuardSpec;
  readonly roleDef: RoleDef;
  readonly weapon: WeaponProfile;
  readonly stationary: boolean;
  private settle = 0;
  private burstLeft = 0;
  private helmetOn: boolean;
  private laser: THREE.Line | null = null;
  // ---- scripted runner (the harbour courier)
  /** Has broken cover and is running the escape route. */
  bolted = false;
  /** Reached the end of the route (jib tip): crouches, gives up. */
  cornered = false;
  /** Carried over the agent's shoulder (vs dragged by the arms). */
  shouldered = false;
  private runIdx = 1;
  private segT = 0;
  private segFrom = new THREE.Vector3();

  constructor(private game: Game, spec: GuardSpec) {
    this.spec = spec;
    this.type = spec.type;
    this.enforcer = spec.enforcer;
    this.name = spec.name;
    this.roleDef = ROLES[spec.role];
    this.weapon = this.roleDef.weapon;
    this.stationary = this.roleDef.stationary;
    this.hp = this.roleDef.hp;
    this.helmetOn = this.roleDef.helmet;
    this.rig = new Humanoid(this.roleDef.outfit, { gun: this.weapon.gun, armed: spec.role !== 'courier' });
    if (spec.runner) this.stripped = true; // a civilian: no uniform to take
    if (this.weapon.windup > 0) {
      const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      this.laser = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.laser.frustumCulled = false;
      this.laser.visible = false;
      game.scene.add(this.laser);
    }
    this.pos.copy(spec.pos);
    this.home.copy(spec.pos);
    this.yaw = this.lookYaw = this.homeYaw = spec.yaw;
    game.scene.add(this.rig.root);
    this.icon = iconSprite('!', '#ff3030', 0.55);
    this.iconQ = iconSprite('?', '#ffd23a', 0.55);
    this.icon.position.y = 2.35; this.iconQ.position.y = 2.35;
    this.icon.visible = this.iconQ.visible = false;
    this.rig.root.add(this.icon, this.iconQ);
    if (this.enforcer) {
      this.dot = iconSprite('dot', '#ffffff', 0.22);
      this.dot.position.y = 2.15;
      this.rig.root.add(this.dot);
    }
    this.lastPos.copy(this.pos);
  }

  get alive(): boolean { return this.vital === Vital.OK || this.vital === Vital.STUNNED; }
  get conscious(): boolean { return this.vital === Vital.OK; }
  get isBody(): boolean { return this.vital === Vital.UNCONSCIOUS || this.vital === Vital.DEAD; }
  get stateName(): string { return STATE_NAMES[this.state]; }
  eye(out = new THREE.Vector3()): THREE.Vector3 { return out.set(this.pos.x, this.pos.y + 1.62, this.pos.z); }
  forward(out = new THREE.Vector3()): THREE.Vector3 { return out.set(-Math.sin(this.lookYaw), 0, -Math.cos(this.lookYaw)); }

  // ------------------------------------------------------------------ events
  takeDamage(n: number, headshot: boolean, knowsAttacker = true): void {
    if (!this.alive) return;
    if (headshot && this.helmetOn) {
      this.helmetOn = false;
      n *= 0.5;
      this.game.particles.sparks(this.eye(new THREE.Vector3()), 12, 0xffe0a0, 5);
      this.game.sound.bulletImpact(this.pos, true);
    }
    this.hp -= n;
    if (this.hp <= 0) { this.die(); return; }
    if (knowsAttacker) {
      this.lastSeen.copy(this.game.playerFeet());
      this.enterCombat('hit');
    }
    void headshot;
  }

  die(): void {
    if (this.vital === Vital.DEAD) return;
    const wasKO = this.vital === Vital.UNCONSCIOUS;
    this.vital = Vital.DEAD;
    this.wasKilled = true;
    this.game.stats.kills++;
    if (wasKO) this.game.stats.knockouts--;
    this.onDown();
  }

  knockOut(): void {
    if (!this.alive) return;
    this.vital = Vital.UNCONSCIOUS;
    this.game.stats.knockouts++;
    this.onDown();
  }

  tranq(): void {
    if (!this.alive || this.vital === Vital.STUNNED) return;
    this.vital = Vital.STUNNED;
    this.stunT = 1.3;
  }

  private onDown(): void {
    if (this.laser) this.laser.visible = false;
    this.icon.visible = this.iconQ.visible = false;
    if (this.dot) this.dot.visible = false;
    this.state = GuardState.PATROL;
    this.suspicion = 0;
    this.game.sound.bodyDrop(this.pos);
    this.game.noise.emit(this.pos, 4, 'impact', false);
    this.game.pickups.dropFrom(this);
  }

  /** Checkpoint restore: this guard was already dealt with – take them out of the level silently. */
  removeFromPlay(killed: boolean): void {
    this.vital = killed ? Vital.DEAD : Vital.UNCONSCIOUS;
    this.wasKilled = killed;
    if (this.laser) this.laser.visible = false;
    this.icon.visible = this.iconQ.visible = false;
    if (this.dot) this.dot.visible = false;
    this.state = GuardState.PATROL;
    this.suspicion = 0;
    this.hidden = true;
    this.found = true;
    this.rig.root.visible = false;
  }

  /** Courier breaks from the table and starts the escape route. */
  bolt(): void {
    if (this.bolted || !this.conscious || !this.spec.runner) return;
    this.bolted = true;
    this.runIdx = 1;
    this.segT = 0;
    this.segFrom.copy(this.pos);
    this.game.sound.alertStinger();
  }

  /** Checkpoint restore: put the courier back on the route at waypoint `i` (or the end). */
  setRunnerIndex(i: number): void {
    const R = this.spec.runner;
    if (!R) return;
    this.bolted = true;
    this.runIdx = Math.min(i, R.length);
    this.segFrom.copy(R[Math.max(0, this.runIdx - 1)].p);
    this.pos.copy(this.segFrom);
    this.segT = 0;
  }

  get runnerIndex(): number { return this.runIdx; }

  /** Checkpoint restore: the courier lies unconscious at `p`. */
  restoreDowned(p: THREE.Vector3): void {
    this.vital = Vital.UNCONSCIOUS;
    this.bolted = true;
    this.pos.copy(p);
    this.icon.visible = this.iconQ.visible = false;
    this.rig.root.visible = true;
    this.hidden = false;
    this.found = true;
  }

  private updateRunner(dt: number): void {
    const g = this.game, R = this.spec.runner!;
    if (!this.bolted) {
      this.speed = 0;
      this.rig.animate(dt, 0, 0, 'sit', g.time);
      return;
    }
    const pp = g.playerFeet();
    const d = Math.hypot(pp.x - this.pos.x, pp.z - this.pos.z) + Math.abs(pp.y - this.pos.y) * 0.5;
    if (this.runIdx >= R.length) {
      // cornered at the end of the crane jib: crouch and watch the agent
      if (!this.cornered) { this.cornered = true; g.hud.toast(`${this.name} is cornered on the crane jib!`); }
      this.speed = 0;
      this.lookYaw = this.yaw = dampAngle(this.yaw, yawTo(pp.x - this.pos.x, pp.z - this.pos.z), 4, dt);
      this.rig.animate(dt, 0, 0, 'crouch', g.time);
      return;
    }
    const tgt = R[this.runIdx];
    // rubber band: never truly outruns the agent, never lets him catch up too easily
    let v = d < 7 ? 6.3 : d < 16 ? 5.9 : d < 30 ? 5.0 : 3.2;
    const dy = tgt.p.y - this.segFrom.y;
    const len = Math.max(0.05, Math.hypot(tgt.p.x - this.segFrom.x, tgt.p.z - this.segFrom.z));
    if (!tgt.jump && Math.abs(dy) > 0.5) v *= 0.75;
    this.segT = Math.min(1, this.segT + (v * dt) / len);
    const t = this.segT;
    this.pos.x = this.segFrom.x + (tgt.p.x - this.segFrom.x) * t;
    this.pos.z = this.segFrom.z + (tgt.p.z - this.segFrom.z) * t;
    const arc = tgt.jump ? Math.min(1.2, 0.4 + len * 0.25) * 4 * t * (1 - t) : 0;
    this.pos.y = this.segFrom.y + dy * t + arc;
    const want = Math.atan2(-(tgt.p.x - this.segFrom.x), -(tgt.p.z - this.segFrom.z));
    this.lookYaw = this.yaw = dampAngle(this.yaw, want, 10, dt);
    this.speed = v;
    if (t >= 1) {
      if (tgt.jump) { g.sound.bodyDrop(this.pos); g.noise.emit(this.pos, 8, 'land', false); }
      this.segFrom.copy(tgt.p);
      this.runIdx++;
      this.segT = 0;
    }
    this.rig.animate(dt, tgt.jump && t < 0.9 ? 1 : v, 0, 'stand', g.time);
  }

  /** Runner knocked out mid-route (rooftop, jump arc): drop onto whatever is below. */
  private settleOnGround(): void {
    const gh = this.game.world.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.6, 0.3);
    if (gh > -Infinity && gh < this.pos.y) this.pos.y = gh;
  }

  hide(): void {
    this.hidden = true;
    this.rig.root.visible = false;
  }

  /** Guard reacts to a sound. */
  hear(e: NoiseEvent, dist: number): void {
    if (!this.conscious || this.state === GuardState.COMBAT) return;
    const g = this.game;
    if (e.kind === 'gunshot' || e.kind === 'explosion') {
      this.goAlert(e.pos);
      return;
    }
    if (e.kind === 'footstep' || e.kind === 'land') {
      // footsteps only matter if the player has no business being here
      if (!g.playerIsTrespassing()) return;
      this.suspicion = Math.min(0.9, this.suspicion + (dist < 3 ? 0.5 : 0.25));
      this.investigate(e.pos, false);
      return;
    }
    if (e.kind === 'vehicle') return;
    if (e.kind === 'coin') { this.investigate(e.pos, true); return; }
    // silenced shot, impacts, glass, scuffles
    this.suspicion = Math.min(0.9, this.suspicion + 0.25);
    this.investigate(e.pos, false);
  }

  investigate(p: THREE.Vector3, distraction: boolean): void {
    if (this.spec.runner) { this.bolt(); return; }
    if (this.state >= GuardState.ALERT) { this.setTarget(p); return; }
    this.state = GuardState.SUSPICIOUS;
    this.investigating = true;
    this.noticeT = distraction ? 0.8 : 1.0;
    this.searchT = rand(3.5, 5);
    this.setTarget(p);
    void distraction;
  }

  goAlert(p: THREE.Vector3, searchTime = 22): void {
    if (!this.conscious) return;
    if (this.spec.runner) { this.bolt(); return; }
    if (this.state === GuardState.COMBAT) return;
    this.state = GuardState.ALERT;
    this.searchT = searchTime;
    this.setTarget(p);
  }

  enterCombat(reason: string): void {
    if (!this.conscious) return;
    if (this.spec.runner) { this.bolt(); return; }
    const g = this.game;
    const first = this.state !== GuardState.COMBAT;
    this.state = GuardState.COMBAT;
    this.suspicion = 1;
    this.lostT = 0;
    if (first) {
      this.fireT = rand(0.5, 1.0) + this.weapon.windup;
      this.settle = 0;
      this.burstLeft = 0;
      g.guards.onGuardEngaged(this, reason);
    }
  }

  private setTarget(p: THREE.Vector3): void {
    this.target.copy(p);
    this.hasTarget = true;
    this.repathT = 0;
  }

  // ------------------------------------------------------------------ update
  update(dt: number): void {
    const g = this.game;
    if (this.spec.runner && !this.dragged && this.vital !== Vital.OK) this.settleOnGround();
    if (this.vital === Vital.STUNNED) {
      this.stunT -= dt;
      this.rig.animate(dt, 0, 0, 'stagger', g.time);
      if (this.stunT <= 0) {
        this.vital = Vital.UNCONSCIOUS;
        g.stats.knockouts++;
        this.onDown();
      }
      this.syncRig();
      return;
    }
    if (this.isBody) {
      this.rig.animate(dt, 0, 0, this.dragged ? (this.shouldered ? 'shoulder' : 'carried') : 'down', g.time);
      this.syncRig();
      return;
    }

    if (this.spec.runner) { this.updateRunner(dt); this.syncRig(); return; }
    this.perceive(dt);
    this.think(dt);
    this.icon.visible = this.state >= GuardState.ALERT;
    this.iconQ.visible = this.state === GuardState.SUSPICIOUS;
    const aim = this.state === GuardState.COMBAT ? 1 : this.state >= GuardState.SUSPICIOUS ? 0.35 : 0;
    this.rig.animate(dt, this.speed, aim, 'stand', g.time);
    this.syncRig();
  }

  private syncRig(): void {
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.isBody ? this.yaw : this.lookYaw;
  }

  private perceive(dt: number): void {
    const g = this.game;
    const P = g.playerInfo;
    this.seesPlayer = false;
    const eye = this.eye(_eye);
    const d = eye.distanceTo(P.chest);
    let maxD = this.state >= GuardState.ALERT ? 42 : 30;
    if (this.stationary) maxD = this.state >= GuardState.ALERT ? 95 : 48;
    if (P.inCar) maxD += 18;
    if (d < maxD && P.active) {
      _dir.subVectors(P.chest, eye).divideScalar(d);
      const fwd = this.forward(_fwd);
      const cosA = fwd.x * _dir.x + fwd.z * _dir.z;
      const fov = Math.cos(((this.stationary ? (this.state >= GuardState.ALERT ? 55 : 32) : this.state >= GuardState.ALERT ? 80 : 58) * Math.PI) / 180);
      if (cosA > fov || d < 2.2) {
        const clear = g.world.lineClear(eye.x, eye.y, eye.z, P.head.x, P.head.y, P.head.z, 'vision')
          || g.world.lineClear(eye.x, eye.y, eye.z, P.chest.x, P.chest.y, P.chest.z, 'vision');
        if (clear && !g.particles.smokeBlocks(eye, P.chest)) this.seesPlayer = true;
      }
    }

    if (this.seesPlayer) {
      this.lastSeen.copy(P.feet);
      const distF = clamp(1.25 - d / maxD, 0.25, 1);
      let v = P.stance * (0.35 + 0.65 * P.light) * distF;
      if (d < 5) v = Math.max(v, 0.9);
      let rate = 0;
      let readsDisguise = false;
      if (g.guards.lockdown) rate = 6;
      else if (P.visibleCrime) rate = 6;
      else if (P.dragging) rate = 4;
      else if (!P.allowed) rate = P.inCar ? 1.6 : 1.3;
      else if (P.armed) rate = 0.8;
      else if (this.enforcer && P.disguised && d < 14) { rate = 0.42; readsDisguise = true; }
      if (this.state >= GuardState.ALERT && rate > 0) rate *= 3;
      if (rate > 0) {
        const before = this.suspicion;
        this.suspicion = Math.min(1, this.suspicion + rate * v * dt);
        if (before < 0.2 && this.suspicion >= 0.2) g.sound.suspiciousTick();
        if (this.suspicion > 0.25 && this.state === GuardState.PATROL) {
          this.state = GuardState.SUSPICIOUS;
          this.noticeT = 1.2;
          this.searchT = 4;
          this.setTarget(P.feet);
        } else if (this.state === GuardState.SUSPICIOUS && this.suspicion > 0.55) {
          this.setTarget(P.feet);
        }
        if (this.suspicion >= 1) {
          if (readsDisguise) g.hud.toast(`${this.name} saw through your disguise!`);
          this.enterCombat(readsDisguise ? 'enforcer' : 'spotted');
        }
      } else if (this.state !== GuardState.COMBAT) {
        this.suspicion = Math.max(0, this.suspicion - dt * 0.15);
      }
    } else if (this.state <= GuardState.SUSPICIOUS) {
      this.suspicion = Math.max(0, this.suspicion - dt * (this.state === GuardState.SUSPICIOUS ? 0.06 : 0.12));
    }

    // body discovery
    this.bodyCheckT -= dt;
    if (this.bodyCheckT <= 0 && this.state !== GuardState.COMBAT) {
      this.bodyCheckT = 0.3;
      for (const b of g.guards.list) {
        if (b === this || !b.isBody || b.hidden || b.found) continue;
        const bd = b.pos.distanceTo(this.pos);
        if (bd > 20) continue;
        _dir.subVectors(b.pos, this.pos).setY(0).normalize();
        const fwd = this.forward(_fwd);
        if (fwd.dot(_dir) < 0.35 && bd > 3) continue;
        if (!g.world.lineClear(eye.x, eye.y, eye.z, b.pos.x, b.pos.y + 0.3, b.pos.z, 'vision')) continue;
        if (bd < 3) {
          b.found = true;
          g.guards.onBodyFound(b, this);
        } else if (this.state < GuardState.ALERT) {
          this.state = GuardState.ALERT;
          this.searchT = 25;
          this.setTarget(b.pos);
          g.sound.alertStinger();
        } else {
          this.setTarget(b.pos);
        }
        break;
      }
    }
  }

  private think(dt: number): void {
    const g = this.game;
    switch (this.state) {
      case GuardState.PATROL: {
        const pts = this.spec.patrol;
        if (pts.length) {
          if (this.waitT > 0) {
            this.waitT -= dt; this.speed = 0;
            this.lookAround(dt, 1);
          } else if (this.moveTo(pts[this.patrolIdx], 1.5, dt)) {
            this.patrolIdx = (this.patrolIdx + 1) % pts.length;
            this.waitT = rand(1.5, 3.5);
          }
        } else {
          if (this.pos.distanceTo(this.home) > 0.8) this.moveTo(this.home, 1.5, dt);
          else { this.speed = 0; this.lookAround(dt, 0.8, this.homeYaw); }
        }
        break;
      }
      case GuardState.SUSPICIOUS: {
        if (this.noticeT > 0) {
          this.noticeT -= dt; this.speed = 0;
          this.face(this.target, dt, 6);
          break;
        }
        if (this.moveTo(this.target, 2.2, dt)) {
          this.speed = 0;
          this.searchT -= dt;
          this.lookAround(dt, 2.2);
          if (this.searchT <= 0) this.calmDown();
        }
        if (!this.seesPlayer && this.suspicion < 0.02 && !this.investigating) this.calmDown();
        break;
      }
      case GuardState.ALERT: {
        if (g.guards.lockdown) {
          this.searchT = 999;
          if (this.repathT <= 0 && this.pos.distanceTo(this.target) < 3) this.setTarget(g.guards.huntPoint(this));
        }
        if (this.moveTo(this.target, 3.9, dt)) {
          this.searchT -= dt;
          this.speed = 0;
          this.lookAround(dt, 3);
          this.waitT -= dt;
          if (this.waitT <= 0) {
            this.waitT = rand(2.5, 4);
            const n = g.level.nav.near(this.target.x, this.target.z, 1);
            if (n.length) {
              const p = g.level.nav.nodes[n[Math.floor(Math.random() * n.length)]];
              if (Math.abs(p.y - this.pos.y) < 2) this.setTarget(p);
            }
          }
          if (this.searchT <= 0) this.calmDown();
        }
        break;
      }
      case GuardState.COMBAT: {
        const P = g.playerInfo;
        if (this.seesPlayer) {
          this.lostT = 0;
          this.face(P.feet, dt, 10);
          const d = this.pos.distanceTo(P.feet);
          // reposition: close in, back off, or use nearby cover
          if (d > 20) this.moveTo(P.feet, 3.8, dt, false);
          else if (d < 5 && !P.inCar) {
            const away = _tmp.subVectors(this.pos, P.feet).setY(0).normalize().multiplyScalar(3).add(this.pos);
            this.moveTo(away, 2.5, dt, false);
            this.face(P.feet, dt, 10);
          } else {
            if (!this.coverTarget) this.coverTarget = g.guards.findCover(this, P.feet);
            if (this.coverTarget && this.pos.distanceTo(this.coverTarget) > 0.7) {
              this.moveTo(this.coverTarget, 3.6, dt, false);
              this.face(P.feet, dt, 10);
            } else this.speed = 0;
          }
          const W = this.weapon;
          this.settle = Math.min(1, this.settle + dt / W.settle);
          this.fireT -= dt;
          if (this.laser) {
            const on = this.fireT < W.windup && this.burstLeft <= 0;
            this.laser.visible = on;
            if (on) {
              const m = this.rig.muzzle(_tmp);
              const pos = this.laser.geometry.attributes.position as THREE.BufferAttribute;
              const jitter = (1 - this.settle) * 0.6 + 0.08;
              pos.setXYZ(0, m.x, m.y, m.z);
              pos.setXYZ(1, P.chest.x + rand(-jitter, jitter), P.chest.y + rand(-jitter, jitter), P.chest.z + rand(-jitter, jitter));
              pos.needsUpdate = true;
            }
          }
          if (this.fireT <= 0) {
            if (this.burstLeft <= 0) this.burstLeft = W.burst;
            // a guard hugging a wall can poke his muzzle through it – fire from the eye instead
            const muz = this.rig.muzzle(new THREE.Vector3());
            const eye = this.eye(_eye);
            if (!g.world.lineClear(eye.x, eye.y, eye.z, muz.x, muz.y, muz.z, 'bullet')) muz.copy(eye);
            g.guards.fireAtPlayer(muz, W, this.settle, this.pos);
            this.burstLeft--;
            this.fireT = this.burstLeft > 0 ? W.burstGap : rand(W.delay * 0.8, W.delay * 1.35) + W.windup;
            if (this.laser) this.laser.visible = false;
          }
        } else {
          this.settle = Math.max(0, this.settle - dt * 0.6);
          if (this.laser) this.laser.visible = false;
          this.lostT += dt;
          this.coverTarget = null;
          if (this.moveTo(this.lastSeen, 4.0, dt)) this.lookAround(dt, 3);
          if (this.lostT > 6) {
            this.state = GuardState.ALERT;
            this.searchT = g.guards.lockdown ? 999 : 24;
            this.setTarget(this.lastSeen);
          }
        }
        break;
      }
    }
    if (this.state === GuardState.PATROL && this.speed > 0.1) this.lookYaw = dampAngle(this.lookYaw, this.yaw, 6, dt);
  }

  private calmDown(): void {
    this.state = GuardState.PATROL;
    this.investigating = false;
    this.hasTarget = false;
    this.suspicion = Math.min(this.suspicion, 0.1);
    this.path = [];
  }

  private lookAround(dt: number, rate: number, base?: number): void {
    this.lookAroundT -= dt * rate;
    if (this.lookAroundT <= 0) {
      this.lookAroundT = rand(2.5, 5);
      this.lookOffset = rand(-1.1, 1.1);
    }
    const b = base ?? this.yaw;
    this.lookYaw = dampAngle(this.lookYaw, b + this.lookOffset, 2.5, dt);
  }

  private face(p: THREE.Vector3, dt: number, rate: number): void {
    const yaw = yawTo(p.x - this.pos.x, p.z - this.pos.z);
    this.lookYaw = dampAngle(this.lookYaw, yaw, rate, dt);
    this.yaw = this.lookYaw;
  }

  /** Path-follow toward `dest`. Returns true when arrived. */
  private moveTo(dest: THREE.Vector3, speed: number, dt: number, turnBody = true): boolean {
    const g = this.game;
    if (this.stationary) { this.speed = 0; if (turnBody) this.face(dest, dt, 3); return true; }
    const dx = dest.x - this.pos.x, dz = dest.z - this.pos.z;
    if (dx * dx + dz * dz < 0.5 * 0.5 && Math.abs(dest.y - this.pos.y) < 1.5) { this.speed = 0; return true; }
    this.repathT -= dt;
    if (this.repathT <= 0 || this.pathGoal.distanceToSquared(dest) > 2.25 || this.pathIdx >= this.path.length) {
      this.path = g.level.nav.path(g.world, this.pos, dest);
      this.pathIdx = 0;
      this.pathGoal.copy(dest);
      this.repathT = this.state >= GuardState.ALERT ? 1.2 : 4;
    }
    let wp = this.path[this.pathIdx];
    while (wp && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 0.6 && this.pathIdx < this.path.length - 1) {
      this.pathIdx++; wp = this.path[this.pathIdx];
    }
    if (!wp) { this.speed = 0; return true; }
    const wx = wp.x - this.pos.x, wz = wp.z - this.pos.z;
    const len = Math.hypot(wx, wz);
    if (len < 0.05) { this.pathIdx++; return false; }
    const ty = yawTo(wx, wz);
    this.yaw = dampAngle(this.yaw, ty, 8, dt);
    if (turnBody) this.lookYaw = dampAngle(this.lookYaw, ty, 8, dt);
    const align = Math.max(0.2, Math.cos(wrapAngle(ty - this.yaw)));
    this.speed = speed * align;
    let nx = this.pos.x + (wx / len) * this.speed * dt;
    let nz = this.pos.z + (wz / len) * this.speed * dt;
    [nx, nz] = g.world.resolveCircle(nx, nz, 0.33, this.pos.y + 0.55, this.pos.y + 1.7, (c) => c.tag !== 'door');
    [nx, nz] = g.guards.separate(this, nx, nz);
    const gh = g.world.groundHeight(nx, nz, this.pos.y + 0.6, 0.2);
    if (gh > -Infinity && this.pos.y - gh < 1.2) {
      this.pos.x = nx; this.pos.z = nz;
      this.pos.y = gh > this.pos.y ? gh : Math.max(gh, this.pos.y - 9 * dt);
    }
    // unstick
    this.stuckT += dt;
    if (this.stuckT > 1.5) {
      if (this.pos.distanceTo(this.lastPos) < 0.3 && this.speed > 0.5) { this.repathT = 0; this.path = []; this.pathIdx = 0; this.pathGoal.set(1e9, 0, 0); }
      this.lastPos.copy(this.pos);
      this.stuckT = 0;
    }
    return false;
  }
}

const _eye = new THREE.Vector3(), _dir = new THREE.Vector3(), _fwd = new THREE.Vector3(), _tmp = new THREE.Vector3();
