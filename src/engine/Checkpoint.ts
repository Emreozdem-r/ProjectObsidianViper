import * as THREE from 'three';
import type { Game } from './Game';
import { Phase } from './Mission';
import { currentMission } from './Missions';
import type { ArsenalSave } from '../player/Arsenal';
import { DisguiseType, DISGUISE_SLEEVE } from '../stealth/Disguise';

/**
 * Mission checkpoints. A checkpoint is a small snapshot saved at each objective milestone.
 * Retrying reloads the page (a clean world) and then re-applies the snapshot: mission phase,
 * player / car / Vera positions, guards already taken out, disguise, inventory and stats.
 */
export interface CheckpointData {
  name: string;
  phase: Phase;
  inCar: boolean;
  player: [number, number, number, number];
  car: [number, number, number, number];
  carHealth: number;
  companion: 'captive' | 'follow' | 'hold' | 'car';
  compPos: [number, number, number];
  down: { i: number; killed: boolean }[];
  disguise: DisguiseType;
  disguiseChanges: number;
  stats: Game['stats'];
  time: number;
  arsenal: ArsenalSave;
}

const KEY = `ov-checkpoint-${currentMission()}`;
const RESTORE = 'ov-restore';

export class Checkpoints {
  current: CheckpointData | null = null;
  /** Snapshot waiting to be applied when the player presses CONTINUE after a reload. */
  pending: CheckpointData | null = null;

  constructor(private game: Game) {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) this.current = JSON.parse(raw) as CheckpointData;
      if (sessionStorage.getItem(RESTORE)) { sessionStorage.removeItem(RESTORE); this.pending = this.current; }
    } catch { this.current = null; }
  }

  save(name: string): void {
    const g = this.game;
    const P = g.player, C = g.car, comp = g.companion;
    const data: CheckpointData = {
      name,
      phase: g.mission.phase,
      inCar: g.inCar,
      player: [P.pos.x, P.pos.y, P.pos.z, P.yaw],
      car: [C.pos.x, C.pos.y, C.pos.z, C.yaw],
      carHealth: Math.max(C.health, C.maxHealth * 0.6),
      companion: comp.state === 'captive' ? 'captive' : comp.state === 'car' ? 'car' : comp.state === 'hold' ? 'hold' : 'follow',
      compPos: [comp.pos.x, comp.pos.y, comp.pos.z],
      down: g.guards.list.map((gd, i) => ({ i, gd })).filter((x) => !x.gd.conscious).map((x) => ({ i: x.i, killed: x.gd.wasKilled })),
      disguise: g.disguise.current,
      disguiseChanges: g.disguise.changes,
      stats: { ...g.stats },
      time: g.time,
      arsenal: g.arsenal.snapshot(),
    };
    this.current = data;
    try { sessionStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage full / disabled */ }
    g.hud.checkpoint(name);
  }

  clear(): void {
    this.current = null;
    this.pending = null;
    try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  }

  /** Reload the page and resume from the last checkpoint. */
  reloadFromCheckpoint(): void {
    try { sessionStorage.setItem(RESTORE, '1'); } catch { /* ignore */ }
    location.reload();
  }

  /** Apply a snapshot to a freshly built world. Call after the audio is unlocked. */
  apply(cp: CheckpointData): void {
    const g = this.game;
    g.time = cp.time;
    Object.assign(g.stats, cp.stats);
    cp.down.forEach(({ i, killed }) => { const gd = g.guards.list[i]; if (gd && !gd.spec.runner) gd.removeFromPlay(killed); });
    g.player.teleport(cp.player[0], cp.player[1], cp.player[2], cp.player[3]);
    g.player.health = g.player.maxHealth;
    // Operation III enables the car (and Vera) from its phase logic, so restore the phase first
    if (g.missionId === 3) g.mission.restorePhase(cp.phase);
    if (g.car.enabled) {
      g.car.place(new THREE.Vector3(cp.car[0], cp.car[1], cp.car[2]), cp.car[3]);
      g.car.health = cp.carHealth;
    }
    if (cp.disguise !== DisguiseType.SUIT) {
      g.disguise.wear(cp.disguise);
      g.viewmodel.setSleeveColor(DISGUISE_SLEEVE[cp.disguise]);
    }
    g.disguise.changes = cp.disguiseChanges;
    g.arsenal.restore(cp.arsenal);
    if (cp.companion !== 'captive' && !g.companion.disabled && g.missionId !== 3) {
      // a follower respawns at the agent's side; a holding Vera stays where she was told to wait
      const at = cp.companion === 'hold'
        ? new THREE.Vector3(cp.compPos[0], cp.compPos[1], cp.compPos[2])
        : new THREE.Vector3(cp.player[0] + Math.sin(cp.player[3]) * 1.2, cp.player[1], cp.player[2] + Math.cos(cp.player[3]) * 1.2);
      g.companion.restoreRescued(at, cp.companion === 'hold');
    }
    if (g.missionId !== 3) g.mission.restorePhase(cp.phase);
    if (cp.inCar) {
      g.enterCar(true);
      if (cp.companion === 'car' && g.companion.state !== 'car') { g.companion.enterCar(); g.car.model.passenger.root.visible = true; }
    }
    g.hud.toast(`Resumed from checkpoint: ${cp.name}`);
  }
}
