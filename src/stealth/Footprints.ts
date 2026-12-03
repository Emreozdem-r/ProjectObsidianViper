import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { GuardState } from '../ai/Guard';
import { ZoneType } from '../world/Zones';

interface Print {
  x: number; z: number; yaw: number; t: number;
  /** Left by the agent in his own clothes on restricted ground – worth following. */
  sus: boolean;
  noticed: boolean;
  /** Trail id: consecutive prints of one run / jump sequence. */
  trail: number;
}

const MAX = 240;
const LIFE = 110;            // seconds until the snow has filled a print in
const FRESH = 75;            // guards only care about tracks younger than this
const FRESH_COL = new THREE.Color(0x7f93b4);
const SNOW_COL = new THREE.Color(0xeef2f8);

/**
 * Footprints in fresh powder (Operation III). Walking and crouching are light enough to leave no
 * mark; sprinting and jumping punch visible prints. Patrols that see fresh tracks on restricted
 * ground grow suspicious and follow the trail to its newest print.
 */
export class Footprints {
  private mesh: THREE.InstancedMesh;
  private prints: Print[] = [];
  private head = 0;
  private side = 1;
  private trail = 0;
  private lastT = -10;
  private scanT = 0;
  private toastT = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly S = new THREE.Vector3();
  private readonly P = new THREE.Vector3();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private game: Game) {
    const geo = new THREE.CircleGeometry(0.5, 10);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX; i++) { this.mesh.setMatrixAt(i, this.zero); this.mesh.setColorAt(i, SNOW_COL); }
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    game.scene.add(this.mesh);
  }

  /** Footfall event from the FPS controller. */
  onTrack(kind: 'step' | 'jump' | 'land', sprint: boolean, airT: number): void {
    const g = this.game;
    if (kind === 'step' && !sprint) return;          // a careful walk leaves the powder smooth
    if (kind === 'land' && airT < 0.3) return;
    const p = g.player.pos;
    if (p.y > 0.8) return;                           // on a floor / roof, not in the snow
    const zone = g.level.zones.at(p.x, p.y + 0.5, p.z);
    if (zone?.indoors) return;
    if (g.time - this.lastT > 2.5) this.trail++;
    this.lastT = g.time;
    const sus = !!zone && zone.type !== ZoneType.PUBLIC && !(g.disguise.disguised && !g.disguise.compromised);
    const yaw = g.player.yaw;
    if (kind === 'step') {
      this.side = -this.side;
      this.add(p.x, p.z, yaw, this.side * 0.13, 1, sus);
    } else {
      // take-off and landing: both feet, the landing pressed deeper / wider
      const k = kind === 'land' ? 1.2 : 1;
      this.add(p.x, p.z, yaw, -0.14, k, sus);
      this.add(p.x, p.z, yaw, 0.14, k, sus);
    }
  }

  private add(x: number, z: number, yaw: number, off: number, k: number, sus: boolean): void {
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const px = x + rx * off, pz = z + rz * off;
    const i = this.head;
    this.head = (this.head + 1) % MAX;
    this.prints[i] = { x: px, z: pz, yaw, t: this.game.time, sus, noticed: false, trail: this.trail };
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(this.P.set(px, 0.03, pz), this.q, this.S.set(0.24 * k, 1, 0.56 * k));
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, FRESH_COL);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    const g = this.game;
    // the snow slowly fills prints back in
    let dirty = false;
    for (let i = 0; i < this.prints.length; i++) {
      const pr = this.prints[i];
      if (!pr) continue;
      const age = g.time - pr.t;
      if (age > LIFE) { this.mesh.setMatrixAt(i, this.zero); this.prints[i] = undefined as unknown as Print; dirty = true; continue; }
      if ((i + Math.floor(g.time * 2)) % 8 === 0) { this.mesh.setColorAt(i, this.c.copy(FRESH_COL).lerp(SNOW_COL, Math.pow(age / LIFE, 1.5))); dirty = true; }
    }
    if (dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }

    this.toastT -= dt;
    this.scanT -= dt;
    if (this.scanT > 0) return;
    this.scanT = 0.3;
    const eye = new THREE.Vector3();
    for (const gd of g.guards.list) {
      if (!gd.conscious || gd.state >= GuardState.ALERT || gd.spec.role === 'boss') continue;
      const e = gd.eye(eye);
      const fwd = gd.forward(new THREE.Vector3());
      let seen = -1;
      for (let i = 0; i < this.prints.length; i++) {
        const pr = this.prints[i];
        if (!pr || !pr.sus || pr.noticed || g.time - pr.t > FRESH) continue;
        const dx = pr.x - e.x, dz = pr.z - e.z, d = Math.hypot(dx, dz);
        if (d > 13 || d < 0.3) continue;
        if ((dx * fwd.x + dz * fwd.z) / d < 0.35) continue;
        if (!g.world.lineClear(e.x, e.y, e.z, pr.x, 0.15, pr.z, 'vision')) continue;
        seen = i; break;
      }
      if (seen < 0) continue;
      // follow the trail to its newest print
      const tr = this.prints[seen].trail;
      let best = this.prints[seen];
      for (const pr of this.prints) {
        if (!pr || pr.trail !== tr) continue;
        pr.noticed = true;
        if (pr.t > best.t) best = pr;
      }
      gd.suspicion = Math.max(gd.suspicion, 0.55);
      gd.investigate(new THREE.Vector3(best.x, 0, best.z), false);
      if (this.toastT <= 0) {
        this.toastT = 8;
        g.hud.toast(`${gd.name} found fresh tracks in the snow – and is following them`);
      }
    }
  }
}
