import * as THREE from 'three';

export type NoiseKind = 'footstep' | 'land' | 'silenced' | 'gunshot' | 'coin' | 'impact' | 'fight' | 'explosion' | 'vehicle' | 'glass';

export interface NoiseEvent {
  pos: THREE.Vector3;
  radius: number;
  kind: NoiseKind;
  /** True if the noise points at the player (footsteps, shots) rather than a lure (coin). */
  fromPlayer: boolean;
  time: number;
}

/** Sound propagation bus – AI listeners poll the events emitted this frame. */
export class NoiseSystem {
  events: NoiseEvent[] = [];
  private time = 0;

  emit(pos: THREE.Vector3, radius: number, kind: NoiseKind, fromPlayer = kind !== 'coin'): void {
    this.events.push({ pos: pos.clone(), radius, kind, fromPlayer, time: this.time });
  }

  /** Drop events older than this step; called after AI has consumed them. */
  update(dt: number): void {
    this.time += dt;
    if (this.events.length) this.events = this.events.filter((e) => this.time - e.time < 0.05);
  }
}
