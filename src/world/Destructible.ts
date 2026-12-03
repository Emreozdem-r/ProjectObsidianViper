import * as THREE from 'three';
import type { Collider, CollisionWorld } from '../engine/Physics';
import type { Particles } from '../engine/Particles';
import type { SoundEngine } from '../audio/SoundEngine';

export type DestructibleKind = 'wood' | 'metal' | 'gate';

/** Roadblocks, barricades and the fortress gate – smashed by the car or blown up. */
export class Destructible {
  hp: number;
  destroyed = false;
  readonly center: THREE.Vector3;
  /** Minimum ram speed (m/s) needed to smash through. */
  readonly ramSpeed: number;

  constructor(
    readonly kind: DestructibleKind,
    readonly object: THREE.Object3D,
    readonly colliders: Collider[],
    hp: number,
    private debrisColor: number,
    public enabled = true,
  ) {
    this.hp = hp;
    this.ramSpeed = kind === 'wood' ? 9 : kind === 'metal' ? 20 : 30;
    const box = new THREE.Box3().setFromObject(object);
    this.center = box.getCenter(new THREE.Vector3());
    for (const c of colliders) { c.ref = this; c.active = enabled; }
    object.visible = enabled;
  }

  setEnabled(on: boolean): void {
    if (this.destroyed) return;
    this.enabled = on;
    this.object.visible = on;
    for (const c of this.colliders) c.active = on;
  }

  damage(n: number, world: CollisionWorld, particles: Particles, sound: SoundEngine): boolean {
    if (this.destroyed || !this.enabled) return false;
    this.hp -= n;
    if (this.hp <= 0) { this.destroy(world, particles, sound); return true; }
    particles.sparks(this.center, 4);
    return false;
  }

  destroy(world: CollisionWorld, particles: Particles, sound: SoundEngine): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.object.visible = false;
    for (const c of this.colliders) world.remove(c);
    particles.debrisBurst(this.center, this.kind === 'wood' ? 18 : 12, this.debrisColor, this.kind === 'gate' ? 0.9 : 0.5, 10);
    particles.puff(this.center, 10, 0x555555, 1.2, 3, 1.5);
    if (this.kind === 'wood') sound.woodSmash(this.center);
    else { sound.crash(this.center, 1.2); particles.sparks(this.center, 30, 0xffc070, 12); }
  }
}
