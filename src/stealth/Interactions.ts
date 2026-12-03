import * as THREE from 'three';
import type { Game } from '../engine/Game';
import { Guard, GuardState } from '../ai/Guard';
import { DisguiseType, DISGUISE_SLEEVE } from './Disguise';
import type { Container } from '../world/LevelBuilder';
import { Pickups, type Pickup } from '../player/Pickups';

type HoldKind = 'disguise' | 'hostage';

/**
 * Context-sensitive on-foot interactions: takedowns (E), taking uniforms (hold E),
 * dragging / hiding bodies (G), freeing the hostage, starting the uplink, locked doors.
 */
export class Interactions {
  dragging: Guard | null = null;
  private holdT = 0;
  private holdKind: HoldKind | null = null;
  private holdTarget: unknown = null;
  private pickOnRelease: Pickup | null = null;
  /** Weapon to give back after a shoulder carry. */
  private carriedFrom: import('../player/Viewmodel').WeaponId | null = null;

  constructor(private game: Game) {}

  private nearestBody(maxD: number): Guard | null {
    const p = this.game.player.pos;
    let best: Guard | null = null, bd = maxD;
    for (const gd of this.game.guards.list) {
      if (!gd.isBody || gd.hidden || gd === this.dragging) continue;
      const d = gd.pos.distanceTo(p);
      if (d < bd) { bd = d; best = gd; }
    }
    return best;
  }

  private takedownTarget(): Guard | null {
    const g = this.game;
    const p = g.player.pos;
    const fwd = g.player.forward(new THREE.Vector3()).setY(0).normalize();
    let best: Guard | null = null, bd = 1.9;
    for (const gd of g.guards.list) {
      if (!gd.conscious || gd.state === GuardState.COMBAT) continue;
      const to = new THREE.Vector3().subVectors(gd.pos, p).setY(0);
      const d = to.length();
      if (d > bd || Math.abs(gd.pos.y - p.y) > 1) continue;
      to.normalize();
      if (fwd.dot(to) < 0.4) continue;
      // must approach from behind (or the guard must be distracted / looking away)
      const gf = gd.forward(new THREE.Vector3());
      const behind = gf.dot(to) > 0.15; // guard looks the same way we push
      if (!behind && gd.seesPlayer) continue;
      best = gd; bd = d;
    }
    return best;
  }

  private nearContainer(): Container | null {
    const p = this.game.player.pos;
    for (const c of this.game.level.containers) {
      if (c.bodies >= c.capacity) continue;
      if (c.pos.distanceTo(p) < 2.6 && Math.abs(c.pos.y - p.y) < 1) return c;
    }
    return null;
  }

  update(dt: number, allowInput: boolean): void {
    const g = this.game, inp = g.input, P = g.player;
    const prompts: string[] = [];
    let progress: number | null = null;

    // ---- dragging
    if (this.dragging && this.dragging.shouldered) {
      // fireman's carry (the harbour courier): heavy, slow, no sprint, no jump, no weapons
      const b = this.dragging;
      const f = P.forward(new THREE.Vector3()).setY(0).normalize();
      const rx = -f.z, rz = f.x;
      const hx = P.pos.x + rx * 0.3 + f.x * 0.14, hz = P.pos.z + rz * 0.3 + f.z * 0.14;
      b.pos.set(hx + f.x * 0.97, P.pos.y + 1.28 - (P.crouching ? 0.45 : 0), hz + f.z * 0.97);
      b.yaw = P.yaw + Math.PI;
      P.speedMul = 0.5; P.canSprint = false; P.canJump = false;
      prompts.push(`Carrying ${b.name} · <kbd>G</kbd>Put him down`);
      const extra = g.mission.carryPrompt?.();
      if (extra) prompts.push(extra);
      if (allowInput && inp.wasPressed('KeyG')) this.putDown();
      g.hud.setPrompt(prompts.join('<br>'));
      g.hud.setProgress(null);
      return;
    }
    if (this.dragging) {
      const b = this.dragging;
      const back = P.forward(new THREE.Vector3()).setY(0).normalize().multiplyScalar(-1.15);
      const tx = P.pos.x + back.x, tz = P.pos.z + back.z;
      b.pos.x += (tx - b.pos.x) * Math.min(1, dt * 10);
      b.pos.z += (tz - b.pos.z) * Math.min(1, dt * 10);
      const gh = g.world.groundHeight(b.pos.x, b.pos.z, P.pos.y + 0.6);
      b.pos.y = gh > -Infinity ? gh : P.pos.y;
      b.yaw = P.yaw + Math.PI;
      P.speedMul = 0.55; P.canSprint = false;
      const c = this.nearContainer();
      prompts.push(c ? `<kbd>G</kbd>Hide body in ${c.kind}` : '<kbd>G</kbd>Drop body');
      if (allowInput && inp.wasPressed('KeyG')) {
        if (c) {
          c.bodies++;
          b.hide();
          g.stats.bodiesHidden++;
          g.sound.bodyDrop(c.pos);
          g.hud.toast(`Body hidden in ${c.kind}`);
          if (c.lid) { c.lid.rotation.x = -0.6; setTimeout(() => { if (c.lid) c.lid.rotation.x = 0; }, 600); }
        } else g.sound.bodyDrop(b.pos);
        b.dragged = false;
        this.dragging = null;
        P.speedMul = 1; P.canSprint = true;
      }
      g.hud.setPrompt(prompts.join('<br>'));
      g.hud.setProgress(null);
      return;
    }
    P.speedMul = 1; P.canSprint = true; P.canJump = true;

    // ---- candidates
    const td = this.takedownTarget();
    const body = this.nearestBody(2.2);
    const comp = g.companion;
    const hostage = comp.state === 'captive' && comp.pos.distanceTo(P.pos) < 2.4 ? comp : null;
    const hackable = g.mission.canStartHack(P.pos);
    let lockedDoor: string | null = null;
    for (const d of g.level.doors) {
      if (d.locked && d.pos.distanceTo(P.pos) < 3.4 && Math.abs(d.pos.y - P.pos.y) < 2) lockedDoor = d.name;
    }
    const carNear = g.car.enabled && g.car.pos.distanceTo(P.pos) < 4.6;
    const pick = td ? null : g.pickups.nearest(P.pos);

    if (td) prompts.push('<kbd>F</kbd>Subdue (non-lethal takedown)');
    if (hostage) prompts.push('<kbd>Hold F</kbd>Free Vera Lune');
    if (hackable) prompts.push('<kbd>F</kbd>Begin Quantum Uplink');
    if (pick && !hackable && !hostage) prompts.push(`<kbd>F</kbd>Pick up ${Pickups.label(pick.kind)}`);
    if (body && !td) {
      if (!body.stripped) prompts.push(`<kbd>Hold F</kbd>Take ${body.type === 'officer' ? 'Officer' : 'Guard'} disguise`);
      prompts.push(body.spec.runner ? (body.wasKilled ? '<kbd>G</kbd>Drag body' : `<kbd>G</kbd>Lift ${body.name} onto your shoulder`) : '<kbd>G</kbd>Drag body');
    }
    if (lockedDoor && !td) {
      const officer = g.disguise.current === DisguiseType.OFFICER && !g.disguise.compromised;
      if (!officer) prompts.push(`${lockedDoor}: locked · EMP it (slot 3 + <kbd>RMB</kbd>) or wear an Officer uniform`);
    }
    if (carNear && !td && !hostage && !hackable && !pick && !(body && !body.stripped)) prompts.push('<kbd>F</kbd>Enter Spy-Car');

    if (allowInput) {
      if (inp.wasPressed('KeyF')) {
        if (td) this.takedown(td);
        else if (hackable) g.mission.startHack();
        else if (hostage) { this.holdKind = 'hostage'; this.holdTarget = hostage; this.holdT = 0; }
        else if (body && !body.stripped) { this.holdKind = 'disguise'; this.holdTarget = body; this.holdT = 0; this.pickOnRelease = pick; }
        else if (pick) g.pickups.take(pick);
        else if (carNear) g.enterCar();
      }
      if (this.holdKind && inp.isDown('KeyF')) {
        const valid = (this.holdKind === 'disguise' && this.holdTarget === body) || (this.holdKind === 'hostage' && this.holdTarget === hostage);
        if (!valid) this.holdKind = null;
        else {
          this.holdT += dt;
          const need = this.holdKind === 'disguise' ? 1.2 : 1.6;
          progress = this.holdT / need;
          if (this.holdT >= need) {
            if (this.holdKind === 'disguise' && body) this.takeDisguise(body);
            if (this.holdKind === 'hostage') comp.free();
            this.holdKind = null;
            progress = null;
          }
        }
      } else {
        // a quick tap on F next to a body + gun picks the gun up; holding takes the uniform
        if (this.holdKind === 'disguise' && this.holdT < 0.3 && this.pickOnRelease && g.pickups.list.includes(this.pickOnRelease)) g.pickups.take(this.pickOnRelease);
        this.holdKind = null;
        this.pickOnRelease = null;
      }

      if (inp.wasPressed('KeyG') && body) this.pickUp(body);
    }
    g.hud.setPrompt(prompts.join('<br>'));
    g.hud.setProgress(progress);
  }

  /** Grab a body: drag it, or shoulder it if it is the (living) courier. */
  pickUp(body: Guard): void {
    this.dragging = body;
    body.dragged = true;
    body.shouldered = !!body.spec.runner && !body.wasKilled;
    this.game.sound.bodyDrop(body.pos);
    if (body.shouldered) { this.carriedFrom = this.game.arsenal.weapon; this.game.arsenal.select('unarmed'); }
    if (body.shouldered) this.game.hud.toast(`${body.name} is on your shoulder – you are slow, and your hands are full`);
  }

  putDown(): void {
    const g = this.game, P = g.player, b = this.dragging;
    if (!b) return;
    const f = P.forward(new THREE.Vector3()).setY(0).normalize();
    b.pos.set(P.pos.x + f.x * 1.1, P.pos.y, P.pos.z + f.z * 1.1);
    const gh = g.world.groundHeight(b.pos.x, b.pos.z, P.pos.y + 0.6, 0.3);
    if (gh > -Infinity) b.pos.y = gh; else b.pos.set(P.pos.x, P.pos.y, P.pos.z);
    g.sound.bodyDrop(b.pos);
    b.dragged = false; b.shouldered = false;
    this.dragging = null;
    P.speedMul = 1; P.canSprint = true; P.canJump = true;
    if (this.carriedFrom) { g.arsenal.select(this.carriedFrom); this.carriedFrom = null; }
  }

  private takedown(gd: Guard): void {
    const g = this.game;
    gd.knockOut();
    g.sound.takedown();
    g.noise.emit(gd.pos, 3.5, 'fight', false);
    g.arsenal.crimeT = 1.2;
    g.viewmodel.punch();
    g.hud.toast(`${gd.name} subdued`);
  }

  private takeDisguise(body: Guard): void {
    const g = this.game;
    body.stripped = true;
    body.rig.setOutfit('stripped');
    const t = body.type === 'officer' ? DisguiseType.OFFICER : DisguiseType.GUARD;
    g.disguise.wear(t);
    g.viewmodel.setSleeveColor(DISGUISE_SLEEVE[t]);
    g.sound.disguise();
    g.hud.toast(t === DisguiseType.OFFICER ? 'Disguised as Officer – full access, beware Enforcers (white dot)' : 'Disguised as Guard – trespass zones are open to you');
  }

  dropAll(): void {
    if (this.dragging) { this.dragging.dragged = false; this.dragging.shouldered = false; this.dragging = null; }
    this.game.player.speedMul = 1; this.game.player.canSprint = true; this.game.player.canJump = true;
  }
}
