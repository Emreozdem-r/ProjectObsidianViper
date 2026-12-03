import * as THREE from 'three';
import type { Game } from '../engine/Game';
import type { Guard } from '../ai/Guard';
import { gunMesh, type LongGun } from '../world/GunModels';
import { makeGlowTexture } from '../engine/Textures';
import { PLAYER_GUNS } from './Arsenal';

export type PickupKind = LongGun | 'ammo';

export interface Pickup {
  kind: PickupKind;
  pos: THREE.Vector3;
  root: THREE.Group;
  glint: THREE.Sprite;
  mag: number;
  reserve: number;
  phase: number;
}

const LABEL: Record<PickupKind, string> = {
  rifle: 'Assault rifle', smg: 'Suppressed SMG', shotgun: 'Combat shotgun', sniper: 'Marksman rifle', ammo: 'Pistol ammo',
};

/** Weapons dropped by downed guards – lying on the ground, picked up with F. */
export class Pickups {
  readonly list: Pickup[] = [];
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.42, envMapIntensity: 1.3 });
  private ammoGeo = new THREE.BoxGeometry(0.16, 0.09, 0.1);
  private ammoMat = new THREE.MeshStandardMaterial({ color: 0x3a4030, roughness: 0.7 });
  private glintMat: THREE.SpriteMaterial;

  constructor(private game: Game) {
    this.glintMat = new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xffd890, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  static label(k: PickupKind): string { return LABEL[k]; }

  /** Called when a guard goes down: their weapon falls beside them. */
  dropFrom(gd: Guard): void {
    const kind = gd.weapon.gun;
    if (kind === 'none' || gd.rig.gunKind === 'none' || !gd.rig.gun.visible) return;
    gd.rig.gun.visible = false;
    const side = new THREE.Vector3(Math.cos(gd.yaw), 0, -Math.sin(gd.yaw)).multiplyScalar(0.75);
    const p = gd.pos.clone().add(side);
    if (kind === 'pistol') { this.spawn('ammo', p, 0, 14); return; }
    const def = PLAYER_GUNS[kind];
    this.spawn(kind, p, def.mag, Math.round(def.mag * (1 + Math.random())));
  }

  spawn(kind: PickupKind, at: THREE.Vector3, mag: number, reserve: number): void {
    const g = this.game;
    const pos = at.clone();
    const gh = g.world.groundHeight(pos.x, pos.z, pos.y + 0.8);
    if (gh > -Infinity) pos.y = gh;
    const root = new THREE.Group();
    if (kind === 'ammo') {
      const m = new THREE.Mesh(this.ammoGeo, this.ammoMat); m.position.y = 0.045; root.add(m);
    } else {
      const m = gunMesh(kind, this.mat);
      m.rotation.set(0, 0, Math.PI / 2);   // lying on its side
      m.position.y = 0.03;
      root.add(m);
    }
    root.rotation.y = Math.random() * Math.PI * 2;
    root.position.copy(pos);
    const glint = new THREE.Sprite(this.glintMat);
    glint.scale.setScalar(0.5);
    glint.position.y = 0.12;
    root.add(glint);
    g.scene.add(root);
    this.list.push({ kind, pos, root, glint, mag, reserve, phase: Math.random() * 6 });
  }

  nearest(p: THREE.Vector3, maxD = 1.9): Pickup | null {
    let best: Pickup | null = null, bd = maxD;
    for (const k of this.list) {
      if (Math.abs(k.pos.y - p.y) > 1.2) continue;
      const d = Math.hypot(k.pos.x - p.x, k.pos.z - p.z);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  take(k: Pickup): void {
    const i = this.list.indexOf(k);
    if (i < 0) return;
    this.list.splice(i, 1);
    this.game.scene.remove(k.root);
    this.game.arsenal.pickUp(k.kind, k.mag, k.reserve);
  }

  update(dt: number, time: number): void {
    void dt;
    for (const k of this.list) k.glint.scale.setScalar(0.35 + 0.15 * Math.sin(time * 3 + k.phase));
  }
}
