import * as THREE from 'three';
import type { Game } from '../engine/Game';
import type { SpyCar } from './SpyCar';
import type { Target } from '../ai/EnemyVehicles';

interface Missile { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; target: Target | null; life: number; }
interface Mine { mesh: THREE.Group; pos: THREE.Vector3; life: number; }

/** Spy-car gadgets: autocannons, lock-on micro-missiles, smoke screen, oil slick / EMP mines. */
export class VehicleWeapons {
  ammo = 240;
  private fireCd = 0;
  private barrel = 0;
  missileCd = 0;
  smokeCd = 0;
  oilCd = 0;
  private smokeBurst = 0;
  private smokeT = 0;
  locks: Target[] = [];
  private missiles: Missile[] = [];
  mines: Mine[] = [];
  private missileGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6);
  private missileMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.5, roughness: 0.4 });
  readonly MISSILE_CD = 6; readonly SMOKE_CD = 12; readonly OIL_CD = 8;

  constructor(private game: Game, private car: SpyCar) {}

  update(dt: number, active: boolean): void {
    const g = this.game, inp = g.input, car = this.car;
    const coPilot = g.companion.state === 'car';
    this.fireCd -= dt;
    this.missileCd = Math.max(0, this.missileCd - dt * (coPilot ? 1.5 : 1));
    this.smokeCd = Math.max(0, this.smokeCd - dt);
    this.oilCd = Math.max(0, this.oilCd - dt);
    if (!inp.mouseDown[0] || !car.combat) this.ammo = Math.min(240, this.ammo + dt * 14);

    // lock-on preview
    this.locks = car.combat ? g.enemies.lockTargets(car.pos, car.forward(new THREE.Vector3()), 130, 0.42, 4) : [];

    if (active) {
      if (car.combat && inp.mouseDown[0] && this.fireCd <= 0 && this.ammo >= 1) this.fireCannon();
      if (inp.wasPressed('KeyR')) {
        if (!car.combat) g.hud.toast('Deploy combat mode first [Tab / RMB]');
        else if (this.missileCd > 0) g.hud.toast('Missiles reloading');
        else this.fireMissiles();
      }
      if (inp.wasPressed('KeyQ') && this.smokeCd <= 0) {
        this.smokeCd = this.SMOKE_CD; this.smokeBurst = 6; this.smokeT = 0;
        g.sound.smoke();
      }
      if (inp.wasPressed('KeyE') && this.oilCd <= 0) this.dropMine();
    }
    // smoke screen trail
    if (this.smokeBurst > 0) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = 0.25; this.smokeBurst--;
        const p = car.local(0, 0.6, 3.2, new THREE.Vector3());
        g.particles.smokeScreen(p, car.vel);
      }
    }
    this.updateMissiles(dt);
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.life -= dt;
      (m.mesh.children[1] as THREE.Mesh).visible = Math.sin(g.time * 10) > 0;
      if (m.life <= 0) { g.scene.remove(m.mesh); this.mines.splice(i, 1); continue; }
      if (g.enemies.triggerMine(m.pos)) {
        g.particles.sparks(m.pos, 30, 0x40c8ff, 8);
        g.sound.emp(m.pos);
        g.scene.remove(m.mesh); this.mines.splice(i, 1);
      }
    }
  }

  private fireCannon(): void {
    const g = this.game, car = this.car;
    this.fireCd = 0.085;
    this.ammo -= 1;
    this.barrel ^= 1;
    const mz = this.game.car.model.cannonMuzzles[this.barrel];
    const o = car.local(mz.x, car.model.cannons.position.y + 0.08, mz.z, new THREE.Vector3());
    let d = car.forward(new THREE.Vector3());
    const t = g.enemies.lockTargets(car.pos, d, 110, 0.2, 1)[0];
    if (t) d = t.pos.clone().sub(o).normalize();
    d.x += (Math.random() - 0.5) * 0.02; d.y += (Math.random() - 0.5) * 0.02; d.z += (Math.random() - 0.5) * 0.02;
    d.normalize();
    g.particles.muzzle(o, 0xffc060, 0.7);
    g.sound.cannon();
    const range = 140;
    const wh = g.world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, range, 'bullet');
    let tEnd = wh ? wh.t : range;
    const eh = g.enemies.rayHit(o, d, tEnd);
    const gh = g.guards.rayGuards(o, d, eh ? eh.t : tEnd);
    if (gh.guard) { tEnd = gh.t; gh.guard.takeDamage(60, gh.head); }
    else if (eh) { tEnd = eh.t; eh.apply(9); }
    else if (wh) {
      const ref = wh.collider.ref as { damage?: (n: number, w: unknown, p: unknown, s: unknown) => boolean } | undefined;
      if (ref && typeof ref.damage === 'function') ref.damage(9, g.world, g.particles, g.sound);
    }
    const end = o.clone().addScaledVector(d, tEnd);
    g.particles.sparks(end, 3, 0xffd080, 4);
    g.particles.tracer(o, end, 0xffd080);
    if (!g.guards.lockdown) g.noise.emit(car.pos, 45, 'gunshot', true);
  }

  private fireMissiles(): void {
    const g = this.game, car = this.car;
    this.missileCd = this.MISSILE_CD;
    const targets = this.locks.length ? this.locks : [null as Target | null];
    targets.forEach((t, i) => {
      setTimeout(() => {
        const pod = car.model.pods[i % 2];
        const o = pod.getWorldPosition(new THREE.Vector3());
        const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
        g.scene.add(mesh);
        const v = car.forward(new THREE.Vector3()).multiplyScalar(30).add(car.vel);
        v.y += 4;
        this.missiles.push({ mesh, pos: o, vel: v, target: t, life: 4 });
        g.sound.missile();
      }, i * 130);
    });
    if (this.locks.length) g.sound.lockOn();
  }

  private updateMissiles(dt: number): void {
    const g = this.game;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      if (m.target && m.target.alive) {
        const want = m.target.pos.clone().sub(m.pos).normalize().multiplyScalar(70);
        m.vel.lerp(want, Math.min(1, dt * 4));
      } else {
        m.vel.multiplyScalar(1 + dt * 0.5);
        if (m.vel.length() > 80) m.vel.setLength(80);
      }
      const step = m.vel.length() * dt;
      const dir = m.vel.clone().normalize();
      const wh = g.world.raycast(m.pos.x, m.pos.y, m.pos.z, dir.x, dir.y, dir.z, step, 'bullet');
      let boom = !!wh || m.life <= 0;
      if (m.target && m.target.alive && m.pos.distanceTo(m.target.pos) < 2.2) boom = true;
      if (wh) m.pos.set(wh.x, wh.y, wh.z); else m.pos.addScaledVector(dir, step);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      g.particles.flame(m.pos, dir.clone().multiplyScalar(-6), 0xffa040, 0.45, 0.2);
      if (Math.random() < 0.5) g.particles.puff(m.pos, 1, 0x666666, 0.35, 0.3, 1.2);
      if (boom) {
        g.explode(m.pos, 7, 140);
        g.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }
  }

  private dropMine(): void {
    const g = this.game, car = this.car;
    this.oilCd = this.OIL_CD;
    const p = car.local(0, 0, 3.4, new THREE.Vector3());
    p.y = car.pos.y + 0.03;
    const grp = new THREE.Group();
    const slick = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.85 }));
    slick.rotation.x = -Math.PI / 2; grp.add(slick);
    const blink = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshBasicMaterial({ color: 0x40c8ff }));
    blink.position.y = 0.1; grp.add(blink);
    grp.position.copy(p);
    g.scene.add(grp);
    this.mines.push({ mesh: grp, pos: p, life: 25 });
    g.sound.oilDrop();
  }
}
