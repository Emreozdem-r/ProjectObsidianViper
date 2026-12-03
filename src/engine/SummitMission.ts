import * as THREE from 'three';
import type { Game } from './Game';
import { Phase, type MissionLogic } from './Mission';
import type { Guard } from '../ai/Guard';

const COUNTDOWN = 150;
const BLAST_RADIUS = 85;

/**
 * Operation III objective flow, mapped onto the shared Phase enum:
 *  APPROACH      – ride up, cross the restricted ridge to the Aurora compound
 *  INFILTRATE    – find Corvin Hale in the observatory and take him down
 *  RETURN_TO_CAR – Hale's dead-man switch arms the self-destruct; Vera drives the Spy-Car in
 *  ESCAPE        – destroy every interceptor on your tail, reach the extraction tunnel
 *  DONE
 */
export class SummitMission implements MissionLogic {
  phase = Phase.APPROACH;
  hackProgress = 0;
  hacking = false;
  /** Seconds left on the self-destruct (−1 = not armed). */
  countdown = -1;
  veraArrived = false;
  private exploded = false;
  private blasts: { t: number; p: THREE.Vector3; big: boolean }[] = [];
  private alarmT = 0;
  private beepT = 0;
  private nagT = 0;
  private _hale: Guard | null = null;

  constructor(private game: Game) {}

  get hale(): Guard {
    if (!this._hale) this._hale = this.game.guards.list.find((g) => g.spec.role === 'boss')!;
    return this._hale;
  }

  private get jeepsLeft(): number { return this.game.enemies.jeeps.filter((j) => j.alive).length; }

  objectives(): { text: string; done: boolean; optional?: boolean }[] {
    const p = this.phase, g = this.game;
    const list: { text: string; done: boolean; optional?: boolean }[] = [];
    list.push({ text: 'Cross the restricted ridge to the Aurora Observatory (walk – sprinting and jumping leave tracks)', done: p > Phase.APPROACH });
    if (p >= Phase.INFILTRATE) list.push({ text: 'Take down Corvin Hale inside the observatory', done: p > Phase.INFILTRATE });
    if (p >= Phase.RETURN_TO_CAR) list.push({ text: this.veraArrived ? 'Get in the Spy-Car – Vera is waiting in the courtyard [F]' : 'Self-destruct armed – hold out until Vera arrives with the Spy-Car', done: p > Phase.RETURN_TO_CAR });
    if (p >= Phase.ESCAPE) {
      const all = g.enemies.jeeps.length, left = this.jeepsLeft;
      list.push({ text: `Destroy the pursuing interceptors (${all - left}/${all})`, done: left === 0 });
      list.push({ text: 'Drive into the extraction tunnel at the north end of the east road', done: p > Phase.ESCAPE });
    }
    const hale = this.hale;
    list.push({ text: 'Optional: take Hale alive (takedown or tranq dart)', done: hale.isBody && !hale.wasKilled, optional: true });
    return list;
  }

  marker(): { pos: THREE.Vector3; label: string } | null {
    const g = this.game;
    switch (this.phase) {
      case Phase.APPROACH: return { pos: new THREE.Vector3(0, 2.5, 20), label: 'AURORA OBSERVATORY' };
      case Phase.INFILTRATE: return { pos: this.hale.pos.clone().setY(this.hale.pos.y + 2.3), label: 'CORVIN HALE' };
      case Phase.RETURN_TO_CAR: return { pos: g.car.pos.clone().setY(g.car.pos.y + 2.2), label: this.veraArrived ? 'SPY-CAR' : 'VERA LUNE' };
      case Phase.ESCAPE: {
        if (this.jeepsLeft === 0) return { pos: g.level.extraction.clone().setY(4), label: 'EXTRACTION' };
        const P = g.playerInfo.feet;
        let best: THREE.Vector3 | null = null, bd = Infinity;
        for (const j of g.enemies.jeeps) if (j.alive) { const d = j.pos.distanceTo(P); if (d < bd) { bd = d; best = j.pos; } }
        return best ? { pos: best.clone().setY(best.y + 3), label: 'INTERCEPTOR' } : null;
      }
      default: return null;
    }
  }

  /** HUD bar for the self-destruct. */
  timer(): { p: number; text: string } | null {
    if (this.countdown < 0 || this.exploded) return null;
    const s = Math.max(0, Math.ceil(this.countdown));
    const mm = Math.floor(s / 60), ss = (s % 60).toString().padStart(2, '0');
    return { p: this.countdown / COUNTDOWN, text: `STATION SELF-DESTRUCT ${mm}:${ss}${this.veraArrived ? '' : ' · VERA EN ROUTE WITH THE SPY-CAR'}` };
  }

  canStartHack(): boolean { return false; }
  startHack(): void { /* no uplink in this operation */ }
  onHostageFreed(): void { /* no hostage */ }

  restorePhase(p: Phase): void {
    if (p >= Phase.RETURN_TO_CAR) this.armSelfDestruct(true);
    if (p >= Phase.ESCAPE) {
      // the station already went up while we were on the road
      this.exploded = true;
      this.countdown = -1;
      this.game.summit!.dome.visible = false;
      this.game.car.autopilot = null;
      this.veraAtPassengerSeat(true);
      this.game.enemies.spawnAt(this.game.summit!.aheadSpawns);
    }
    this.phase = p;
  }

  update(dt: number): void {
    const g = this.game, P = g.playerInfo;
    if (this.phase === Phase.DONE) return;
    this.updateBlasts(dt);
    switch (this.phase) {
      case Phase.APPROACH:
        if (P.feet.z < 20 && P.feet.z > -130 && Math.abs(P.feet.x) < 60) {
          this.phase = Phase.INFILTRATE;
          g.hud.toast('Inside the Aurora compound. Hale is in the observatory – an officer\'s coat would open its door.');
          g.sound.objective();
          g.checkpoints.save('Aurora compound');
        }
        if (this.hale.isBody) this.armSelfDestruct(false);
        break;
      case Phase.INFILTRATE:
        if (this.hale.isBody) this.armSelfDestruct(false);
        break;
      case Phase.RETURN_TO_CAR:
        if (P.inCar) this.startChase();
        break;
      case Phase.ESCAPE: {
        // inside the tunnel portal (x 141…151, a few metres past its face at z −158)
        const inTunnel = Math.abs(P.feet.x - 146) < 6 && P.feet.z < -161;
        this.nagT -= dt;
        if (inTunnel) {
          if (this.jeepsLeft === 0 && P.inCar) { this.phase = Phase.DONE; g.complete(); return; }
          if (this.jeepsLeft > 0 && this.nagT <= 0) { this.nagT = 6; g.hud.toast('Vera: "Not with them on our tail – they\'d follow us straight through. Lose them for good."'); }
          if (!P.inCar && this.jeepsLeft === 0 && this.nagT <= 0) { this.nagT = 6; g.hud.toast('Vera: "Back in the car – we drive out of here together."'); }
        }
        break;
      }
    }
    // self-destruct clock
    if (this.countdown >= 0 && !this.exploded) {
      this.countdown -= dt;
      this.beepT -= dt;
      if (this.beepT <= 0) { this.beepT = this.countdown < 20 ? 0.35 : 1; g.sound.hackBeep(); }
      if (this.countdown <= 0) this.detonate();
    }
    if (g.guards.lockdown) {
      this.alarmT += dt;
      g.sound.setSirenDistance(Math.max(0, 1 - P.feet.distanceTo(g.summit!.observatory) / 220));
    }
  }

  /** Hale is down: his dead-man switch arms the station; Vera brings the car up the pass. */
  private armSelfDestruct(restore: boolean): void {
    const g = this.game;
    if (this.countdown >= 0 || this.exploded) return;
    this.phase = Phase.RETURN_TO_CAR;
    this.countdown = COUNTDOWN;
    g.guards.lockdown = true;
    if (g.stats.spottedBeforeLockdown < 0) g.stats.spottedBeforeLockdown = g.stats.timesSpotted;
    g.disguise.compromised = true;
    g.sound.setSiren(true);
    g.hud.setAlarm(true);
    g.enemies.activate();
    for (const gd of g.guards.list) if (gd.conscious) gd.goAlert(g.guards.huntPoint(gd), 999);
    // Vera at the wheel of the Spy-Car, coming up from the extraction tunnel
    const car = g.car;
    car.enabled = true;
    car.model.root.visible = true;
    const pas = car.model.passenger.root;
    pas.visible = true;
    pas.position.set(-0.4, 0.05, 0.55);          // in the driver's seat for now
    car.onArrive = () => this.veraAtPassengerSeat(false);
    car.summon(g.roadRoute(car.pos, g.summit!.park), -1);
    if (!restore) {
      const alive = !this.hale.wasKilled;
      g.hud.toast(alive ? 'Hale is out cold – and his heart monitor just tripped a dead-man switch!' : 'Hale is dead – and his heart monitor just tripped a dead-man switch!');
      g.hud.toast('STATION SELF-DESTRUCT IN 2:30. Vera: "I\'m coming up the pass with the car – stay alive!"');
      g.sound.objective();
      g.checkpoints.save('Hale neutralised');
    }
  }

  /** Vera parks in the courtyard and slides across to the passenger seat. */
  private veraAtPassengerSeat(silent: boolean): void {
    const g = this.game;
    if (this.veraArrived) return;
    this.veraArrived = true;
    g.car.model.passenger.root.position.set(0.42, 0.05, 0.55);
    g.car.model.passenger.root.visible = true;
    g.car.onArrive = null;
    g.companion.rescued = true;
    if (!silent) {
      g.hud.toast('Vera slides over to the passenger seat: "You drive – the missiles are mine. Get in!"');
      g.sound.objective();
    }
  }

  private startChase(): void {
    const g = this.game;
    if (!this.veraArrived) this.veraAtPassengerSeat(true);
    this.phase = Phase.ESCAPE;
    g.enemies.spawnAt(g.summit!.aheadSpawns);
    g.hud.toast('Interceptors on the pass, front and back! Destroy them all – then make for the extraction tunnel.');
    g.sound.objective();
    g.checkpoints.save('Getaway');
  }

  private detonate(): void {
    const g = this.game, O = g.summit!.observatory;
    this.exploded = true;
    this.countdown = -1;
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      this.blasts.push({ t: i * 0.28, p: new THREE.Vector3(O.x + Math.sin(a) * (4 + i), 2 + (i % 3) * 3, O.z + Math.cos(a) * (4 + i)), big: i === 8 });
    }
    const P = g.playerInfo.feet;
    if (P.distanceTo(O) < BLAST_RADIUS) {
      setTimeout(() => g.fail('CAUGHT IN THE BLAST · THE SUMMIT TOOK YOU WITH IT'), 1400);
    } else g.hud.toast('The observatory goes up behind you – the whole summit shakes.');
  }

  private updateBlasts(dt: number): void {
    if (!this.blasts.length) return;
    const g = this.game;
    for (const b of this.blasts) {
      b.t -= dt;
      if (b.t > 0) continue;
      g.explode(b.p, 0, 0);
      if (b.big) {
        g.summit!.dome.visible = false;
        g.hud.flashWhite(0.5);
        for (let k = 0; k < 30; k++) g.particles.puff(b.p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 20, Math.random() * 8, (Math.random() - 0.5) * 20)), 1, 0x2a2a2a, 3, 3, 6);
      }
    }
    this.blasts = this.blasts.filter((b) => b.t > 0);
  }
}
