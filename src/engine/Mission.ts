import * as THREE from 'three';
import type { Game } from './Game';

export enum Phase { APPROACH, INFILTRATE, HACK, RETURN_TO_CAR, ESCAPE, DONE }

const TERMINAL = new THREE.Vector3(4, -6, -78.6);

/** What the Game needs from an operation's objective logic. */
export interface MissionLogic {
  phase: Phase;
  hackProgress: number;
  hacking: boolean;
  objectives(): { text: string; done: boolean; optional?: boolean }[];
  marker(): { pos: THREE.Vector3; label: string } | null;
  canStartHack(p: THREE.Vector3): boolean;
  startHack(): void;
  onHostageFreed(): void;
  restorePhase(p: Phase): void;
  update(dt: number): void;
  carryPrompt?(): string | null;
  /** Optional countdown bar (shown in the hack-progress slot). */
  timer?(): { p: number; text: string } | null;
}

/** Objective flow: approach → infiltrate → hack → lockdown → getaway → extraction. */
export class Mission implements MissionLogic {
  phase = Phase.APPROACH;
  hackProgress = 0;
  hacking = false;
  private traceSent = false;
  private beepT = 0;
  private alarmT = 0;

  constructor(private game: Game) {}

  objectives(): { text: string; done: boolean; optional?: boolean }[] {
    const p = this.phase;
    const g = this.game;
    const list: { text: string; done: boolean; optional?: boolean }[] = [];
    list.push({ text: 'Drive the Spy-Car to the Syndicate fortress', done: p > Phase.APPROACH });
    if (p >= Phase.INFILTRATE) list.push({ text: 'Infiltrate the villa and reach the underground vault (disguises · vent in the staff yard)', done: p > Phase.INFILTRATE });
    if (p >= Phase.HACK) list.push({ text: `Hack the Quantum Mainframe ${this.hacking || this.hackProgress > 0 ? `(${Math.floor(this.hackProgress * 100)}%)` : ''}`, done: p > Phase.HACK });
    if (p >= Phase.RETURN_TO_CAR) list.push({ text: 'LOCKDOWN – get back to the Spy-Car', done: p > Phase.RETURN_TO_CAR });
    if (p >= Phase.ESCAPE) list.push({ text: 'Smash the gate and escape through the Extraction Tunnel', done: p > Phase.ESCAPE });
    if (p >= Phase.INFILTRATE) list.push({ text: g.companion.rescued ? 'Vera Lune rescued – keep her with you' : 'Optional: rescue Vera Lune (holding room, east wing)', done: g.companion.rescued, optional: true });
    return list;
  }

  /** Marker the HUD should point at. */
  marker(): { pos: THREE.Vector3; label: string } | null {
    const g = this.game;
    switch (this.phase) {
      case Phase.APPROACH: return { pos: g.level.courtyardEntry, label: 'FORTRESS' };
      case Phase.INFILTRATE: return { pos: new THREE.Vector3(0, -4, -72), label: 'VAULT' };
      case Phase.HACK: return { pos: TERMINAL.clone().setY(-4.5), label: 'MAINFRAME' };
      case Phase.RETURN_TO_CAR: return { pos: g.car.pos.clone().setY(g.car.pos.y + 2), label: 'SPY-CAR' };
      case Phase.ESCAPE: return { pos: g.level.extraction.clone().setY(3), label: 'EXTRACTION' };
      default: return null;
    }
  }

  canStartHack(p: THREE.Vector3): boolean {
    return this.phase === Phase.HACK && !this.hacking && p.distanceTo(TERMINAL) < 3.5;
  }

  startHack(): void {
    if (this.hacking) return;
    this.hacking = true;
    this.game.hud.toast('Uplink planted. Stay within range of the mainframe.');
    this.game.sound.objective();
  }

  onHostageFreed(): void {
    this.game.stats.hostageRescued = true;
    this.game.checkpoints.save('Vera Lune rescued');
  }

  /** Checkpoint restore: jump straight to a phase and recreate its world state. */
  restorePhase(p: Phase): void {
    this.phase = p;
    if (p >= Phase.RETURN_TO_CAR) {
      this.hackProgress = 1;
      this.traceSent = true;
      this.lockdown();
    }
  }

  update(dt: number): void {
    const g = this.game;
    const P = g.playerInfo;
    switch (this.phase) {
      case Phase.APPROACH:
        if (P.feet.z < 40 && P.feet.z > -130 && Math.abs(P.feet.x) < 60) this.advance(Phase.INFILTRATE, 'You are inside. Courtyard is public – the villa is not.', 'Fortress courtyard');
        break;
      case Phase.INFILTRATE:
        if (P.feet.y < -4 && P.feet.z < -60) this.advance(Phase.HACK, 'Vault reached. Plant the uplink at the mainframe terminal.', 'Underground vault');
        break;
      case Phase.HACK: {
        if (!this.hacking) break;
        const inRange = P.feet.distanceTo(g.level.mainframe) < 9 && !P.inCar;
        const helper = g.companion.following && g.companion.pos.distanceTo(g.level.mainframe) < 14;
        if (inRange) {
          this.hackProgress = Math.min(1, this.hackProgress + dt / (helper ? 22 : 42));
          this.beepT -= dt;
          if (this.beepT <= 0) { this.beepT = 0.35; g.sound.hackBeep(); }
        }
        g.sound.setHackHum(inRange, this.hackProgress);
        if (!this.traceSent && this.hackProgress > 0.45) {
          this.traceSent = true;
          g.hud.toast('Trace detected! Guards are coming to check the vault.');
          const cands = g.guards.list.filter((x) => x.conscious && x.pos.y > -2).sort((a, b) => a.pos.distanceTo(g.level.mainframe) - b.pos.distanceTo(g.level.mainframe));
          for (const c of cands.slice(0, 2)) c.investigate(g.level.mainframe.clone().add(new THREE.Vector3(0, 0, 10)), false);
        }
        if (this.hackProgress >= 1) {
          this.hacking = false;
          g.sound.setHackHum(false);
          this.lockdown();
          this.advance(Phase.RETURN_TO_CAR, 'Data extracted! Base-wide LOCKDOWN – run for the car!', 'Data extracted');
        }
        break;
      }
      case Phase.RETURN_TO_CAR:
        if (P.inCar) this.advance(Phase.ESCAPE, 'Gate sealed – ram it with the afterburner [Shift] or use missiles [R]!', 'Getaway');
        break;
      case Phase.ESCAPE:
        if (P.feet.z > 392 && Math.abs(P.feet.x) < 14) { this.phase = Phase.DONE; g.complete(); }
        break;
    }
    if (g.guards.lockdown) {
      this.alarmT += dt;
      const k = (Math.sin(this.alarmT * 6) + 1) / 2;
      for (const l of g.level.alarmLights) l.intensity = 60 * k;
      g.sound.setSirenDistance(Math.max(0, 1 - P.feet.distanceTo(new THREE.Vector3(0, 0, -40)) / 250));
    }
  }

  private advance(p: Phase, msg: string, checkpoint?: string): void {
    this.phase = p;
    this.game.hud.toast(msg);
    this.game.sound.objective();
    if (checkpoint) this.game.checkpoints.save(checkpoint);
  }

  private lockdown(): void {
    const g = this.game;
    g.guards.lockdown = true;
    if (g.stats.spottedBeforeLockdown < 0) g.stats.spottedBeforeLockdown = g.stats.timesSpotted;
    g.disguise.compromised = true;
    g.sound.setSiren(true);
    g.hud.setAlarm(true);
    g.level.gateOpenVisual.visible = false;
    g.level.gate.setEnabled(true);
    for (const r of g.level.roadblocks) r.setEnabled(true);
    g.level.boomBarrier.rotation.z = 0;
    for (const d of g.level.doors) { d.locked = false; d.led.color.setHex(0x30ff60); }
    g.enemies.activate();
    for (const gd of g.guards.list) if (gd.conscious) gd.goAlert(g.guards.huntPoint(gd), 999);
  }
}
