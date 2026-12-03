import * as THREE from 'three';
import type { Game } from './Game';
import { Phase, type MissionLogic } from './Mission';
import type { Guard } from '../ai/Guard';

/**
 * Operation II objective flow, mapped onto the shared Phase enum:
 *  APPROACH      – find Silas Marrow at the café
 *  INFILTRATE    – the chase (rooftops → construction site → crane)
 *  RETURN_TO_CAR – carry the unconscious courier to the speedboat
 *  DONE
 */
export class HarbourMission implements MissionLogic {
  phase = Phase.APPROACH;
  hackProgress = 0;
  hacking = false;
  private _courier: Guard | null = null;

  constructor(private game: Game) {}

  get courier(): Guard {
    if (!this._courier) this._courier = this.game.guards.list.find((g) => !!g.spec.runner)!;
    return this._courier;
  }

  private get carrying(): boolean {
    const d = this.game.interactions.dragging;
    return !!d && d === this.courier && d.shouldered;
  }

  objectives(): { text: string; done: boolean; optional?: boolean }[] {
    const p = this.phase;
    const list: { text: string; done: boolean; optional?: boolean }[] = [];
    list.push({ text: 'Find courier Silas Marrow – Café Marina, harbour plaza', done: p > Phase.APPROACH });
    if (p >= Phase.INFILTRATE) list.push({ text: 'Chase Marrow down and knock him out (he must live)', done: p > Phase.INFILTRATE });
    if (p >= Phase.RETURN_TO_CAR) list.push({ text: this.carrying ? 'Carry Marrow to the speedboat at the north pier' : 'Lift Marrow onto your shoulder [G]', done: p > Phase.RETURN_TO_CAR });
    list.push({ text: 'Optional: leave the bodyguards breathing (no kills)', done: this.game.stats.kills === 0 && p === Phase.DONE, optional: true });
    return list;
  }

  marker(): { pos: THREE.Vector3; label: string } | null {
    const c = this.courier, g = this.game;
    switch (this.phase) {
      case Phase.APPROACH: return { pos: c.pos.clone().setY(c.pos.y + 2.2), label: 'SILAS MARROW' };
      case Phase.INFILTRATE: return { pos: c.pos.clone().setY(c.pos.y + 2.2), label: 'MARROW' };
      case Phase.RETURN_TO_CAR:
        return this.carrying ? { pos: g.level.extraction.clone().setY(2), label: 'SPEEDBOAT' } : { pos: c.pos.clone().setY(c.pos.y + 1), label: 'MARROW' };
      default: return null;
    }
  }

  canStartHack(): boolean { return false; }
  startHack(): void { /* no uplink in this operation */ }
  onHostageFreed(): void { /* no hostage */ }

  carryPrompt(): string | null {
    if (!this.carrying) return null;
    const d = this.game.player.pos.distanceTo(this.game.level.extraction);
    return d < 12 ? 'Bring him aboard the speedboat' : null;
  }

  restorePhase(p: Phase): void {
    this.phase = p;
    if (p >= Phase.RETURN_TO_CAR) {
      const P = this.game.player;
      const f = P.forward(new THREE.Vector3()).setY(0).normalize();
      this.courier.restoreDowned(new THREE.Vector3(P.pos.x + f.x * 1.2, P.pos.y, P.pos.z + f.z * 1.2));
    } else if (p >= Phase.INFILTRATE) this.courier.bolt();
  }

  update(dt: number): void {
    void dt;
    const g = this.game, c = this.courier, P = g.playerInfo;
    if (this.phase === Phase.DONE) return;
    if (c.wasKilled) { g.fail('SILAS MARROW IS DEAD · WHAT HE KNEW DIED WITH HIM'); return; }
    switch (this.phase) {
      case Phase.APPROACH: {
        const d = Math.hypot(P.feet.x - c.pos.x, P.feet.z - c.pos.z);
        const guardsDown = g.guards.list.some((x) => x !== c && x.spec.role === 'bodyguard' && !x.conscious);
        const seenArmed = d < 26 && ((P.armed && g.player.aiming) || P.visibleCrime) && g.world.lineClear(c.pos.x, c.pos.y + 1.5, c.pos.z, P.head.x, P.head.y, P.head.z, 'vision');
        if (d < 13 || seenArmed || guardsDown || c.bolted || !c.conscious) this.startChase();
        break;
      }
      case Phase.INFILTRATE:
        if (c.isBody) {
          this.phase = Phase.RETURN_TO_CAR;
          g.hud.toast('Marrow is out cold. [G] lift him onto your shoulder and get him to the speedboat at the north pier.');
          g.sound.objective();
          g.checkpoints.save('Courier subdued');
        }
        break;
      case Phase.RETURN_TO_CAR:
        if (this.carrying && Math.hypot(P.feet.x - g.level.extraction.x, P.feet.z - g.level.extraction.z) < 4.5) {
          this.phase = Phase.DONE;
          g.complete();
        }
        break;
    }
  }

  private startChase(): void {
    const g = this.game, c = this.courier;
    this.phase = Phase.INFILTRATE;
    if (c.conscious) c.bolt();
    g.hud.toast('Marrow has made you – he is running! Stay on him.');
    g.sound.objective();
    for (const b of g.guards.list) {
      if (b.spec.role !== 'bodyguard' || !b.conscious) continue;
      b.lastSeen.copy(g.playerFeet());
      b.enterCombat('radio');
    }
  }
}
