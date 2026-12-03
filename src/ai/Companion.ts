import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { Humanoid } from './Humanoid';
import { GuardState } from './Guard';
import { dampAngle, rand, yawTo } from '../engine/MathUtil';
import { NavGraph } from '../world/NavGraph';

export type CompanionState = 'captive' | 'follow' | 'hold' | 'car';

/**
 * Vera Lune – the agent's contact: a Syndicate-defecting cryptographer held in the
 * villa. Rescue her (hold E) and she becomes a sidekick: follows you, keeps low when you
 * crouch, covers you with her pistol in a firefight, doubles uplink speed and rides
 * shotgun in the Spy-Car (faster missile reloads).
 */
export class Companion {
  readonly rig = new Humanoid('zoktay', { female: true, armed: true });
  readonly pos = new THREE.Vector3();
  yaw = 0;
  state: CompanionState = 'captive';
  private path: THREE.Vector3[] = [];
  private pathIdx = 0;
  private repathT = 0;
  private speed = 0;
  private fireT = 1;
  private chair: THREE.Group;
  private ropes: THREE.Mesh;
  private sayT = 0;
  rescued = false;

  constructor(private game: Game) {
    const h = game.level.hostage;
    this.pos.copy(h.pos);
    this.yaw = h.yaw;
    game.scene.add(this.rig.root);
    // chair + ropes
    this.chair = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.8 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.5), wood); seat.position.y = 0.5; this.chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.6, 0.06), wood); back.position.set(0, 0.85, 0.25); this.chair.add(back);
    for (const [x, z] of [[-0.24, -0.2], [0.24, -0.2], [-0.24, 0.22], [0.24, 0.22]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), wood); leg.position.set(x, 0.25, z); this.chair.add(leg);
    }
    this.ropes = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 16), new THREE.MeshStandardMaterial({ color: 0xb8a070 }));
    this.ropes.rotation.x = Math.PI / 2; this.ropes.position.set(0, 1.05, 0.05);
    this.chair.add(this.ropes);
    this.chair.position.copy(h.pos);
    this.chair.rotation.y = h.yaw;
    game.scene.add(this.chair);
    this.rig.gun.visible = false;
    // spotlight-ish lamp over her
    const lamp = new THREE.PointLight(0xffc080, 6, 6, 1.5);
    lamp.position.set(h.pos.x, 2.8, h.pos.z);
    game.scene.add(lamp);
  }

  free(): void {
    const g = this.game;
    if (this.state !== 'captive') return;
    this.state = 'follow';
    this.rescued = true;
    this.ropes.visible = false;
    this.rig.gun.visible = true;
    g.sound.objective();
    g.hud.toast('Vera: "About time. I know the vault cipher – get me to that mainframe."');
    g.hud.toast('[H] toggles Vera Lune between follow and hold position');
    g.mission.onHostageFreed();
  }

  /** Checkpoint restore: Vera is already free and standing at `at`. */
  restoreRescued(at: THREE.Vector3, hold: boolean): void {
    this.state = hold ? 'hold' : 'follow';
    this.rescued = true;
    this.ropes.visible = false;
    this.rig.gun.visible = true;
    this.rig.root.visible = true;
    this.pos.copy(at);
    this.path = [];
    this.game.stats.hostageRescued = true;
  }

  enterCar(): void {
    this.state = 'car';
    this.rig.root.visible = false;
  }

  exitCar(at: THREE.Vector3): void {
    this.state = 'follow';
    this.pos.copy(at);
    this.rig.root.visible = true;
    this.path = [];
  }

  toggleHold(): void {
    if (this.state === 'follow') { this.state = 'hold'; this.game.hud.toast('Vera: "Holding here."'); }
    else if (this.state === 'hold') { this.state = 'follow'; this.game.hud.toast('Vera: "Right behind you."'); }
  }

  get following(): boolean { return this.state === 'follow' || this.state === 'hold'; }

  /** Operations without Vera: hidden and inert. */
  disabled = false;

  /** Operation III: Vera starts off-map at the wheel of the Spy-Car. */
  stowInCar(): void {
    this.state = 'car';
    this.rig.root.visible = false;
    this.chair.visible = false;
    this.ropes.visible = false;
  }

  disable(): void {
    this.disabled = true;
    this.rig.root.visible = false;
    this.chair.visible = false;
  }

  update(dt: number): void {
    const g = this.game;
    if (this.disabled) return;
    if (this.state === 'car') return;
    if (this.state === 'captive') {
      this.rig.animate(dt, 0, 0, 'sit', g.time);
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.yaw;
      return;
    }
    const P = g.player;
    const crouch = P.crouching;
    if (this.state === 'follow') {
      const d = this.pos.distanceTo(P.pos);
      if (d > 45 || Math.abs(this.pos.y - P.pos.y) > 8) {
        // lost: catch up out of sight behind the player
        const back = P.forward(new THREE.Vector3()).setY(0).normalize().multiplyScalar(-2);
        const p = P.pos.clone().add(back);
        if (!g.world.overlapsCircle(p.x, p.z, 0.35, p.y + 0.4, p.y + 1.6)) { this.pos.copy(p); this.path = []; }
      } else if (d > 2.6) {
        const run = d > 8 && !crouch;
        this.moveTo(P.pos, crouch ? 2.0 : run ? 5.4 : 3.2, dt);
      } else {
        this.speed = 0;
        this.yaw = dampAngle(this.yaw, yawTo(P.pos.x - this.pos.x, P.pos.z - this.pos.z), 4, dt);
      }
    } else this.speed = 0;

    // cover fire
    this.fireT -= dt;
    let aiming = 0;
    if (this.fireT <= 0) {
      this.fireT = 0.3;
      let best = null as null | (typeof g.guards.list)[number];
      let bd = 22;
      const eye = this.pos.clone().setY(this.pos.y + 1.5);
      for (const gd of g.guards.list) {
        if (!gd.conscious || gd.state !== GuardState.COMBAT) continue;
        const d = gd.pos.distanceTo(this.pos);
        if (d > bd) continue;
        if (!g.world.lineClear(eye.x, eye.y, eye.z, gd.pos.x, gd.pos.y + 1.3, gd.pos.z, 'bullet')) continue;
        best = gd; bd = d;
      }
      if (best) {
        this.fireT = rand(1.1, 1.8);
        this.yaw = yawTo(best.pos.x - this.pos.x, best.pos.z - this.pos.z);
        const to = best.pos.clone().setY(best.pos.y + 1.3);
        g.particles.tracer(eye, to, 0x9fe0ff);
        g.particles.muzzle(eye.clone().lerp(to, 0.03), 0xffc070, 0.4);
        g.sound.silencedShot(this.pos);
        if (Math.random() < 0.6) best.takeDamage(35, false, true);
        aiming = 1;
        if (this.sayT <= 0) { this.sayT = 14; g.hud.toast('Vera: "Covering you!"'); }
      }
    }
    this.sayT -= dt;
    this.rig.animate(dt, this.speed, aiming || (g.guards.anyCombat ? 0.6 : 0), crouch && this.speed < 4 ? 'crouch' : 'stand', g.time);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
    if (this.chair.visible && this.pos.distanceTo(this.chair.position) > 1.5) {/* chair stays */}
  }

  private moveTo(dest: THREE.Vector3, speed: number, dt: number): void {
    const g = this.game;
    this.repathT -= dt;
    if (this.repathT <= 0 || this.pathIdx >= this.path.length) {
      this.path = g.level.nav.path(g.world, this.pos, dest);
      this.pathIdx = 0;
      this.repathT = 0.8;
    }
    let wp = this.path[this.pathIdx];
    while (wp && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 0.6 && this.pathIdx < this.path.length - 1) { this.pathIdx++; wp = this.path[this.pathIdx]; }
    if (!wp) { this.speed = 0; return; }
    const wx = wp.x - this.pos.x, wz = wp.z - this.pos.z, len = Math.hypot(wx, wz);
    if (len < 0.05) return;
    this.yaw = dampAngle(this.yaw, yawTo(wx, wz), 9, dt);
    this.speed = speed;
    let nx = this.pos.x + (wx / len) * speed * dt, nz = this.pos.z + (wz / len) * speed * dt;
    [nx, nz] = g.world.resolveCircle(nx, nz, 0.3, this.pos.y + 0.55, this.pos.y + 1.6, (c) => c.tag !== 'door');
    const gh = g.world.groundHeight(nx, nz, this.pos.y + 0.6, 0.2);
    if (gh > -Infinity && this.pos.y - gh < 1.2) {
      this.pos.x = nx; this.pos.z = nz;
      this.pos.y = gh > this.pos.y ? gh : Math.max(gh, this.pos.y - 9 * dt);
    }
    void NavGraph;
  }
}
