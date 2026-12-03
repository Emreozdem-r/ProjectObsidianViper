import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { isLongGun, type WeaponId } from './Viewmodel';
import type { LongGun } from '../world/GunModels';
import { raySphere } from '../engine/Physics';
import { rand } from '../engine/MathUtil';
import { GuardState } from '../ai/Guard';

interface Projectile { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; kind: 'dart' | 'coin'; life: number; landed: boolean; }

const BASE: WeaponId[] = ['pistol', 'tranq', 'gadget', 'unarmed'];
const NAMES: Record<WeaponId, string> = {
  pistol: 'SILENCED PPK', tranq: 'TRANQUILIZER', gadget: 'COIN · EMP', unarmed: 'UNARMED',
  rifle: 'ASSAULT RIFLE', smg: 'SUPPRESSED SMG', shotgun: 'COMBAT SHOTGUN', sniper: 'MARKSMAN RIFLE',
};
const SHORT: Record<LongGun, string> = { rifle: 'RIFLE', smg: 'SMG', shotgun: 'SHOTGUN', sniper: 'MARKSMAN' };

/** Player-side profiles for weapons picked up from guards. */
export interface PlayerGun { auto: boolean; cd: number; mag: number; pellets: number; dmg: number; head: number; hip: number; ads: number; noise: number; loud: number; reload: number; vehicle: number; range: number; }
export const PLAYER_GUNS: Record<LongGun, PlayerGun> = {
  rifle:   { auto: true,  cd: 0.105, mag: 30, pellets: 1, dmg: 34, head: 110, hip: 0.014, ads: 0.0025, noise: 55, loud: 0.9, reload: 2.1, vehicle: 10, range: 200 },
  smg:     { auto: true,  cd: 0.075, mag: 32, pellets: 1, dmg: 24, head: 75,  hip: 0.018, ads: 0.006,  noise: 13, loud: 0.45, reload: 1.8, vehicle: 6, range: 120 },
  shotgun: { auto: false, cd: 0.85,  mag: 6,  pellets: 9, dmg: 17, head: 34,  hip: 0.055, ads: 0.038,  noise: 60, loud: 1.3, reload: 2.6, vehicle: 6, range: 45 },
  sniper:  { auto: false, cd: 1.2,   mag: 5,  pellets: 1, dmg: 160, head: 400, hip: 0.03, ads: 0.0002, noise: 75, loud: 1.6, reload: 2.8, vehicle: 40, range: 400 },
};

export interface ArsenalSave { mag: number; reserve: number; darts: number; coins: number; emps: number; long: LongGun | null; longMag: number; longReserve: number; }

/** Espionage arsenal: silenced PPK, tranq dart gun, distraction coins / EMP, fists, plus one scavenged long gun. */
export class Arsenal {
  weapon: WeaponId = 'pistol';
  mag = 7; reserve = 28;
  darts = 6; coins = 6; emps = 3;
  long: LongGun | null = null;
  longMag = 0; longReserve = 0;
  private cd = 0;
  private reloadT = 0;
  private projectiles: Projectile[] = [];
  /** > 0 while the player has just done something violent that onlookers would see. */
  crimeT = 0;
  private dartGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6);
  private dartMat = new THREE.MeshBasicMaterial({ color: 0x3cff9a });
  private coinGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.006, 14);
  private coinMat = new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.25 });
  private empRing: THREE.Mesh;
  private empT = 0;

  constructor(private game: Game) {
    this.empRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x40c8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.empRing.rotation.x = Math.PI / 2;
    game.scene.add(this.empRing);
  }

  private get slots(): WeaponId[] { return this.long ? [...BASE, this.long] : BASE; }
  get slot(): number { return this.slots.indexOf(this.weapon); }
  get slotExtra(): string | null { return this.long ? SHORT[this.long] : null; }
  get name(): string { return NAMES[this.weapon]; }
  get ammoText(): string {
    if (isLongGun(this.weapon)) return this.reloadT > 0 ? 'RELOADING' : `${this.longMag} / ${this.longReserve}`;
    switch (this.weapon) {
      case 'pistol': return this.reloadT > 0 ? 'RELOADING' : `${this.mag} / ${this.reserve}`;
      case 'tranq': return `${this.darts} DARTS`;
      case 'gadget': return `${this.coins} COINS · ${this.emps} EMP`;
      default: return '—';
    }
  }
  /** Weapon in hand that a civilian-dressed agent should not be seen with. */
  get armed(): boolean { return this.weapon === 'pistol' || this.weapon === 'tranq' || isLongGun(this.weapon); }
  get scoped(): boolean { return this.weapon === 'sniper' && this.game.player.aimT > 0.85; }

  snapshot(): ArsenalSave {
    return { mag: this.mag, reserve: this.reserve, darts: this.darts, coins: this.coins, emps: this.emps, long: this.long, longMag: this.longMag, longReserve: this.longReserve };
  }
  restore(s: ArsenalSave): void {
    Object.assign(this, { mag: s.mag, reserve: s.reserve, darts: s.darts, coins: s.coins, emps: s.emps, long: s.long, longMag: s.longMag, longReserve: s.longReserve });
    if (this.long) { this.weapon = this.long; this.game.viewmodel.equip(this.long); }
  }

  /** Take a weapon (or ammo) off the ground. A different long gun is swapped – the old one is dropped. */
  pickUp(kind: LongGun | 'ammo', mag: number, reserve: number): void {
    const g = this.game;
    g.sound.ui();
    if (kind === 'ammo') { this.reserve += reserve; g.hud.toast(`+${reserve} PPK rounds`); return; }
    if (this.long === kind) {
      this.longReserve += mag + reserve;
      g.hud.toast(`+${mag + reserve} ${SHORT[kind]} rounds`);
      return;
    }
    if (this.long) {
      const fwd = g.player.forward(new THREE.Vector3()).setY(0).normalize().multiplyScalar(0.6);
      g.pickups.spawn(this.long, g.player.pos.clone().add(fwd), this.longMag, this.longReserve);
    }
    this.long = kind; this.longMag = mag; this.longReserve = reserve;
    this.weapon = 'unarmed'; // force the switch animation
    this.select(kind);
    g.hud.toast(`${NAMES[kind]} picked up – [5] to select. Loud weapons alert the whole base.`);
  }
  select(w: WeaponId): void {
    if (w === this.weapon) return;
    this.weapon = w;
    this.reloadT = 0;
    this.game.viewmodel.equip(w);
    this.game.sound.ui();
  }

  update(dt: number, allowInput: boolean): void {
    const g = this.game, inp = g.input;
    this.cd -= dt;
    this.crimeT = Math.max(0, this.crimeT - dt);
    const carrying = !!g.interactions?.dragging?.shouldered;
    if (carrying) g.player.aiming = false;
    if (allowInput && !carrying) {
      if (inp.wasPressed('Digit1')) this.select('pistol');
      if (inp.wasPressed('Digit2')) this.select('tranq');
      if (inp.wasPressed('Digit3')) this.select('gadget');
      if (inp.wasPressed('Digit4')) this.select('unarmed');
      if (inp.wasPressed('Digit5') && this.long) this.select(this.long);
      if (inp.wheel !== 0) { const sl = this.slots; this.select(sl[(this.slot + (inp.wheel > 0 ? 1 : sl.length - 1)) % sl.length]); }
      if (inp.wasPressed('KeyR') && (this.weapon === 'pistol' || isLongGun(this.weapon))) this.startReload();
      const watch = inp.isDown('KeyT');
      g.player.aiming = !watch && inp.mouseDown[2] && (this.weapon === 'pistol' || this.weapon === 'tranq' || isLongGun(this.weapon)) && this.reloadT <= 0;
      if (!watch && this.cd <= 0) {
        if (inp.mouseDown[0] && (this.weapon === 'pistol' || (isLongGun(this.weapon) && !PLAYER_GUNS[this.weapon].auto) ? inp.mouseWasPressed(0) : true)) this.fire();
        if (inp.mouseWasPressed(2) && this.weapon === 'gadget') this.emp();
      }
    }
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        if (isLongGun(this.weapon)) {
          const n = Math.min(PLAYER_GUNS[this.weapon].mag - this.longMag, this.longReserve);
          this.longMag += n; this.longReserve -= n;
        } else {
          const n = Math.min(7 - this.mag, this.reserve);
          this.mag += n; this.reserve -= n;
        }
      }
    }
    this.updateProjectiles(dt);
    if (this.empT > 0) {
      this.empT -= dt;
      const k = 1 - this.empT / 0.6;
      this.empRing.scale.setScalar(0.5 + k * 10);
      (this.empRing.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
    }
  }

  private startReload(): void {
    if (this.reloadT > 0) return;
    if (isLongGun(this.weapon)) {
      const P = PLAYER_GUNS[this.weapon];
      if (this.longMag >= P.mag || this.longReserve <= 0) return;
      this.reloadT = P.reload;
    } else {
      if (this.mag >= 7 || this.reserve <= 0) return;
      this.reloadT = 1.4;
    }
    this.game.viewmodel.reload();
    this.game.sound.carDoor();
  }

  private aimRay(spread: number): { o: THREE.Vector3; d: THREE.Vector3 } {
    const cam = this.game.camera;
    const o = cam.getWorldPosition(new THREE.Vector3());
    const d = cam.getWorldDirection(new THREE.Vector3());
    d.x += rand(-spread, spread); d.y += rand(-spread, spread); d.z += rand(-spread, spread);
    d.normalize();
    return { o, d };
  }

  private fire(): void {
    const g = this.game;
    if (isLongGun(this.weapon)) { this.fireLong(this.weapon); return; }
    switch (this.weapon) {
      case 'pistol': {
        if (this.reloadT > 0) return;
        if (this.mag <= 0) { this.startReload(); this.cd = 0.3; return; }
        this.mag--;
        this.cd = 0.26;
        const moving = Math.hypot(g.player.vel.x, g.player.vel.z);
        const hip = 0.002 + moving * 0.002 + (g.player.crouching ? 0 : 0.002);
        const { o, d } = this.aimRay(hip * (1 - 0.85 * g.player.aimT));
        g.viewmodel.fire();
        g.sound.silencedShot();
        g.noise.emit(g.player.pos, 7, 'silenced');
        this.crimeT = 1.0;
        g.stats.shots++;
        this.hitscan(o, d, 140, 45, 120, 12);
        if (this.mag === 0) this.startReload();
        break;
      }
      case 'tranq': {
        if (this.darts <= 0) { g.hud.toast('Out of darts'); this.cd = 0.5; return; }
        this.darts--;
        this.cd = 1.1;
        const { o, d } = this.aimRay(0.001);
        const m = new THREE.Mesh(this.dartGeo, this.dartMat);
        g.scene.add(m);
        this.projectiles.push({ mesh: m, pos: o.clone().addScaledVector(d, 0.4), vel: d.clone().multiplyScalar(48), kind: 'dart', life: 3, landed: false });
        g.viewmodel.fire();
        g.sound.tranqShot();
        g.noise.emit(g.player.pos, 2.5, 'silenced');
        this.crimeT = 0.6;
        break;
      }
      case 'gadget': {
        if (this.coins <= 0) { g.hud.toast('No coins left'); this.cd = 0.5; return; }
        this.coins--;
        this.cd = 0.7;
        const { o, d } = this.aimRay(0);
        const m = new THREE.Mesh(this.coinGeo, this.coinMat);
        g.scene.add(m);
        const v = d.clone().multiplyScalar(15); v.y += 3.5;
        this.projectiles.push({ mesh: m, pos: o.clone().addScaledVector(d, 0.3), vel: v, kind: 'coin', life: 12, landed: false });
        g.viewmodel.throwItem();
        g.sound.throwWhoosh();
        break;
      }
      case 'unarmed': {
        this.cd = 0.55;
        g.viewmodel.punch();
        const { o, d } = this.aimRay(0);
        const hit = g.guards.rayGuards(o, d, 2.0);
        const gd = hit.guard;
        if (gd) {
          g.sound.punch(gd.pos);
          g.noise.emit(gd.pos, 6, 'fight', false);
          this.crimeT = 1;
          const unaware = gd.state < GuardState.ALERT && !gd.seesPlayer;
          if (unaware) { gd.knockOut(); g.hud.hitMarker(true); return; }
          gd.hp -= 34;
          g.hud.hitMarker(gd.hp <= 0);
          if (gd.hp <= 0) gd.knockOut();
          else { gd.lastSeen.copy(g.player.pos); gd.enterCombat('hit'); }
        } else g.sound.throwWhoosh();
        break;
      }
    }
  }

  /** Bullet resolution vs world, guards, cameras, lights and vehicles. */
  private fireLong(w: LongGun): void {
    const g = this.game, P = PLAYER_GUNS[w];
    if (this.reloadT > 0) return;
    if (this.longMag <= 0) { this.startReload(); this.cd = 0.3; if (this.longReserve <= 0) g.hud.toast('Out of ammo'); return; }
    this.longMag--;
    this.cd = P.cd;
    const moving = Math.hypot(g.player.vel.x, g.player.vel.z);
    const base = P.hip + (P.ads - P.hip) * g.player.aimT;
    const spread = base * (1 + moving * 0.12) * (g.player.crouching ? 0.75 : 1);
    g.viewmodel.fire();
    if (w === 'smg') g.sound.silencedShot(); else g.sound.loudShot(null, P.loud);
    g.noise.emit(g.player.pos, P.noise, w === 'smg' ? 'silenced' : 'gunshot');
    this.crimeT = 1.2;
    g.stats.shots++;
    for (let i = 0; i < P.pellets; i++) {
      const { o, d } = this.aimRay(spread);
      this.hitscan(o, d, P.range, P.dmg, P.head, P.vehicle, i > 0);
    }
    // recoil climb
    g.player.addRecoil(w === 'sniper' ? 0.03 : w === 'shotgun' ? 0.045 : w === 'rifle' ? 0.011 : 0.007, (Math.random() - 0.5) * 0.008);
    if (this.longMag === 0) this.startReload();
  }

  hitscan(o: THREE.Vector3, d: THREE.Vector3, range: number, dmgBody: number, dmgHead: number, dmgVehicle: number, quiet = false): void {
    const g = this.game;
    const wh = g.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, range, 'bullet');
    let tBest = wh ? wh.t : range;
    let action: (() => void) | null = null;
    const gh = g.guards.rayGuards(o, d, tBest, true);
    if (gh.guard) {
      tBest = gh.t;
      const gd = gh.guard;
      action = () => {
        const p = o.clone().addScaledVector(d, gh.t);
        g.particles.puff(p, 3, 0x551111, 0.15, 0.8, 0.4);
        if (gd.isBody) { if (!gd.wasKilled) gd.die(); return; }
        const dmg = gh.head ? dmgHead : dmgBody;
        gd.takeDamage(dmg, gh.head);
        g.hud.hitMarker(!gd.alive);
        g.sound.hitMarker();
        if (!gd.alive) g.noise.emit(gd.pos, 5, 'impact', false);
        if (gh.head && !gd.alive) g.stats.headshots++;
      };
    }
    for (const c of g.guards.cameras) {
      if (c.destroyed) continue;
      const t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, c.pos.x, c.pos.y, c.pos.z, 0.35);
      if (t >= 0 && t < tBest) { tBest = t; action = () => { c.destroy(); g.hud.hitMarker(false); }; }
    }
    for (const l of g.level.lights) {
      if (!l.on || !l.shootable) continue;
      const t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, l.pos.x, l.pos.y, l.pos.z, 0.32);
      if (t >= 0 && t < tBest) {
        tBest = t;
        action = () => {
          l.on = false;
          if (l.light) l.light.intensity = 0;
          if (l.bulb) (l.bulb.material as THREE.MeshBasicMaterial).color.setHex(0x111111);
          g.sound.glassBreak(l.pos);
          g.particles.sparks(l.pos, 14, 0xfff0c0, 4);
          g.noise.emit(l.pos, 9, 'glass', false);
          g.stats.lightsShot++;
        };
      }
    }
    const vh = g.enemies.rayHit(o, d, tBest);
    if (vh) { tBest = vh.t; action = () => { vh.apply(dmgVehicle); g.hud.hitMarker(false); }; }
    const end = o.clone().addScaledVector(d, tBest);
    if (action) action();
    else if (wh) {
      g.particles.sparks(end, 5, 0xffd090, 3);
      g.particles.puff(end, 2, 0x888888, 0.15, 0.6, 0.5);
      g.sound.bulletImpact(end, wh.collider.tag === 'door' || wh.collider.tag === 'gate');
      g.noise.emit(end, 5, 'impact', false);
    }
    const muzzle = o.clone().addScaledVector(d, 0.6).add(new THREE.Vector3(0, -0.08, 0));
    if (!quiet || Math.random() < 0.35) g.particles.tracer(muzzle, end, 0xfff0b0);
  }

  private emp(): void {
    const g = this.game;
    if (this.emps <= 0) { g.hud.toast('No EMP charges left'); return; }
    this.emps--;
    this.cd = 0.8;
    const p = g.player.pos.clone().setY(g.player.pos.y + 1);
    g.applyEMP(p, 10);
    this.empRing.position.copy(p);
    this.empT = 0.6;
    g.viewmodel.throwItem();
  }

  private updateProjectiles(dt: number): void {
    const g = this.game;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { g.scene.remove(p.mesh); this.projectiles.splice(i, 1); continue; }
      if (p.landed) continue;
      p.vel.y -= (p.kind === 'dart' ? 4 : 18) * dt;
      const step = p.vel.length() * dt;
      const dir = p.vel.clone().normalize();
      const wh = g.world.raycast(p.pos.x, p.pos.y, p.pos.z, dir.x, dir.y, dir.z, step, 'bullet');
      if (p.kind === 'dart') {
        const gh = g.guards.rayGuards(p.pos, dir, wh ? wh.t : step);
        if (gh.guard) {
          gh.guard.tranq();
          g.sound.dartHit(gh.guard.pos);
          g.hud.hitMarker(false);
          g.scene.remove(p.mesh); this.projectiles.splice(i, 1);
          continue;
        }
        if (wh) {
          p.pos.set(wh.x, wh.y, wh.z); p.landed = true; p.life = 4;
          g.sound.dartHit(p.pos);
        } else p.pos.addScaledVector(dir, step);
        p.mesh.position.copy(p.pos);
        p.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      } else {
        if (wh) {
          p.pos.set(wh.x + wh.nx * 0.02, wh.y + wh.ny * 0.02, wh.z + wh.nz * 0.02);
          if (wh.ny > 0.5) {
            p.landed = true; p.life = 15;
            g.noise.emit(p.pos, 16, 'coin', false);
            g.sound.coinClink(p.pos);
            p.mesh.rotation.set(0, 0, 0);
          } else {
            // bounce off walls
            const n = new THREE.Vector3(wh.nx, wh.ny, wh.nz);
            p.vel.reflect(n).multiplyScalar(0.4);
            g.sound.coinClink(p.pos);
          }
        } else p.pos.addScaledVector(dir, step);
        p.mesh.position.copy(p.pos);
        if (!p.landed) p.mesh.rotation.x += dt * 25;
      }
    }
  }
}
