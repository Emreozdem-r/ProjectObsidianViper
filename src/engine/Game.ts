import * as THREE from 'three';
import { Input } from './Input';
import { CollisionWorld } from './Physics';
import { Particles } from './Particles';
import { Mission, Phase, type MissionLogic } from './Mission';
import { HarbourMission } from './HarbourMission';
import { currentMission, launchMission, markComplete, takeBriefFlag, type MissionId } from './Missions';
import { HarbourBuilder, HARBOUR_SEA_Y } from '../world/HarbourBuilder';
import { SummitBuilder, type SummitInfo } from '../world/SummitBuilder';
import { SummitMission } from './SummitMission';
import { Footprints } from '../stealth/Footprints';
import { applyArcticPalettes } from '../ai/Humanoid';
import { SoundEngine } from '../audio/SoundEngine';
import { HUD } from '../ui/HUD';
import { Menu } from '../ui/Menu';
import { NoiseSystem } from '../stealth/Noise';
import { DisguiseSystem, DisguiseType, DISGUISE_SLEEVE } from '../stealth/Disguise';
import { Interactions } from '../stealth/Interactions';
import { FPSController } from '../player/FPSController';
import { Viewmodel } from '../player/Viewmodel';
import { Arsenal } from '../player/Arsenal';
import { LevelBuilder, type Level } from '../world/LevelBuilder';
import { Environment } from '../world/Environment';
import { ZoneType, ZONE_COLOR, ZONE_LABEL } from '../world/Zones';
import { GuardManager } from '../ai/GuardManager';
import { Companion } from '../ai/Companion';
import { EnemyManager } from '../ai/EnemyVehicles';
import { SpyCar } from '../vehicle/SpyCar';
import { clamp, damp } from './MathUtil';
import { Checkpoints } from './Checkpoint';
import { Pickups } from '../player/Pickups';
import { isLongGun } from '../player/Viewmodel';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export enum GameState { MENU, PLAYING_FPS, PLAYING_VEHICLE, PAUSED, MISSION_COMPLETE, GAME_OVER }

const FIXED_DT = 1 / 60;

export interface PlayerInfo {
  active: boolean; inCar: boolean;
  feet: THREE.Vector3; chest: THREE.Vector3; head: THREE.Vector3;
  stance: number; light: number; zone: ZoneType; allowed: boolean;
  armed: boolean; disguised: boolean; dragging: boolean; visibleCrime: boolean; crouch: boolean; speed: number;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 1500);
  readonly input: Input;
  readonly world = new CollisionWorld();
  readonly sound = new SoundEngine();
  readonly hud = new HUD();
  readonly menu: Menu;
  readonly noise = new NoiseSystem();
  readonly disguise = new DisguiseSystem();
  readonly player: FPSController;
  readonly viewmodel = new Viewmodel();
  readonly particles: Particles;
  readonly env: Environment;
  readonly level: Level;
  readonly guards: GuardManager;
  readonly arsenal: Arsenal;
  readonly interactions: Interactions;
  readonly companion: Companion;
  readonly car: SpyCar;
  readonly enemies: EnemyManager;
  readonly mission: MissionLogic;
  readonly missionId: MissionId = currentMission();
  readonly checkpoints: Checkpoints;
  readonly pickups: Pickups;
  /** Operation III landmarks (null elsewhere). */
  readonly summit: SummitInfo | null = null;
  /** Snow footprints (Operation III only). */
  readonly footprints: Footprints | null = null;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  settings = { sensitivity: 1, volume: 0.8, invertY: false, rain: false, bloom: true };
  state = GameState.MENU;
  private prevPlayState = GameState.PLAYING_FPS;
  private acc = 0;
  private last = performance.now();
  time = 0;
  stats = {
    kills: 0, knockouts: 0, headshots: 0, shots: 0, timesSpotted: 0, bodiesFound: 0, bodiesHidden: 0,
    camerasDisabled: 0, lightsShot: 0, vehiclesDestroyed: 0, turretsDestroyed: 0, barricadesSmashed: 0,
    hostageRescued: false,
    /** timesSpotted frozen when the lockdown starts (-1 = not yet); the alarm itself does not count against stealth. */
    spottedBeforeLockdown: -1,
  };
  playerInfo: PlayerInfo = {
    active: false, inCar: false, feet: new THREE.Vector3(), chest: new THREE.Vector3(), head: new THREE.Vector3(),
    stance: 1, light: 0.5, zone: ZoneType.PUBLIC, allowed: true, armed: false, disguised: false, dragging: false,
    visibleCrime: false, crouch: false, speed: 0,
  };
  private transT = 1;
  private transFrom = new THREE.Vector3();
  private transFromQ = new THREE.Quaternion();
  private fpsFrames = 0; private fpsT = 0;
  private searchT = 0;

  get inCar(): boolean { return this.state === GameState.PLAYING_VEHICLE; }

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const day = this.missionId === 2, snow = this.missionId === 3, sunlit = day || snow;
    this.renderer.toneMappingExposure = snow ? 1.0 : day ? 1.2 : 1.5;
    if (sunlit) { this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    if (snow) {
      applyArcticPalettes();
      DISGUISE_SLEEVE[DisguiseType.GUARD] = 0xdadfe5;
      DISGUISE_SLEEVE[DisguiseType.OFFICER] = 0x2a3242;
    }
    container.appendChild(this.renderer.domElement);
    this.input = new Input(this.renderer.domElement);
    this.player = new FPSController(this);
    this.env = new Environment(this.scene);
    this.env.onThunder = () => this.sound.explosion(null, 0.5);
    if (day) { this.env.setDay(HARBOUR_SEA_Y); this.sound.daytime = true; }
    if (snow) { this.env.setSnow(); this.sound.daytime = true; }
    this.env.initReflections(this.renderer);
    this.particles = new Particles(this.scene);
    this.viewmodel.initEnv(this.renderer);
    // post: HDR render → half-res bloom on lamps, muzzle flashes, neon → tone-map output
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Safety net: a single NaN/Inf pixel (e.g. from an MSAA edge sample) would be smeared by the
    // bloom blur into big black blocks, so scrub non-finite values and clamp extreme HDR first.
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv);'
        + ' if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);'
        + ' gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), clamp(c.a, 0.0, 1.0)); }',
    }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), sunlit ? 0.16 : 0.5, 0.45, sunlit ? 1.1 : 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    const vig = document.createElement('div');
    vig.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0) 55%,rgba(0,0,0,.42) 100%)';
    document.body.appendChild(vig);
    const t0 = performance.now();
    if (snow) {
      const sb = new SummitBuilder(this.scene, this.world);
      this.level = sb.buildSummit();
      this.summit = sb.summit;
    } else this.level = day ? new HarbourBuilder(this.scene, this.world).buildHarbour() : new LevelBuilder(this.scene, this.world).build();
    console.log(`Level built in ${(performance.now() - t0).toFixed(0)} ms · ${this.world.colliders.length} colliders · ${this.level.nav.nodes.length} nav nodes`);
    this.pickups = new Pickups(this);
    this.guards = new GuardManager(this);
    this.arsenal = new Arsenal(this);
    this.interactions = new Interactions(this);
    this.companion = new Companion(this);
    this.car = new SpyCar(this);
    this.enemies = new EnemyManager(this);
    this.mission = snow ? new SummitMission(this) : day ? new HarbourMission(this) : new Mission(this);
    this.checkpoints = new Checkpoints(this);
    const s = this.level.playerStart;
    this.player.teleport(s.pos.x, s.pos.y, s.pos.z, s.yaw);
    if (day) {
      this.companion.disable();
      this.car.enabled = false;
      this.car.model.root.visible = false;
      this.viewmodel.setCasual(true);
      this.disguise.ownLabel = 'LINEN SHIRT';
    }
    if (snow) {
      // Vera waits off-map at the wheel; the car only joins once Hale is down
      this.companion.stowInCar();
      this.car.enabled = false;
      this.car.model.root.visible = false;
      this.viewmodel.setParka(true);
      this.disguise.ownLabel = 'PARKA';
    }
    if (sunlit) {
      // sun shadows: every opaque lit mesh casts and receives
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.Material;
        if (Array.isArray(m.material) || mat.transparent || (mat as THREE.ShaderMaterial).isShaderMaterial || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) return;
        m.castShadow = true; m.receiveShadow = true;
      });
      for (const gd of this.guards.list) gd.rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    }
    if (snow) {
      const fp = new Footprints(this);
      this.footprints = fp;
      this.player.onTrack = (k, sprint, air) => fp.onTrack(k, sprint, air);
    }

    this.menu = new Menu(this.settings, () => { this.sound.setVolume(this.settings.volume); this.env.rainEnabled = this.settings.rain; });
    this.menu.onStart = () => this.start();
    this.menu.onResume = () => this.resume();
    this.menu.onRestart = () => { this.checkpoints.clear(); location.reload(); };
    this.menu.onCheckpoint = () => this.checkpoints.reloadFromCheckpoint();
    this.menu.onOperations = () => { this.checkpoints.clear(); try { sessionStorage.setItem('ov-mission', String(this.missionId)); } catch { /* ignore */ } location.reload(); };
    this.input.onLockChange = (locked) => {
      if (!locked && (this.state === GameState.PLAYING_FPS || this.state === GameState.PLAYING_VEHICLE)) this.pause();
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.state === GameState.PAUSED && !document.pointerLockElement) { /* stay paused */ }
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.hud.setVisible(false);
    const pend = this.checkpoints.pending;
    if (pend) this.menu.showCheckpoint(pend.name);
    else if (takeBriefFlag()) this.menu.showBrief();
    else this.menu.showTitle();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ state
  start(): void {
    this.sound.unlock();
    this.sound.setVolume(this.settings.volume);
    this.menu.hide();
    this.hud.setVisible(true);
    this.state = GameState.PLAYING_FPS;
    this.input.requestLock();
    const cp = this.checkpoints.pending;
    if (cp) { this.checkpoints.pending = null; this.checkpoints.apply(cp); return; }
    this.checkpoints.clear();
    this.hud.toast(this.missionId === 3
      ? 'Aurora top station, 06:20. Fresh powder on the ridge – walk, don\'t run. Hale is in the observatory to the north.'
      : this.missionId === 2
        ? 'Coral Harbour, 14:10. Silas Marrow is lunching at the Café Marina – close in, but he runs the moment he makes you.'
        : 'Coastal highway, 02:40. The Spy-Car is beside you – [F] to get in.');
  }

  pause(): void {
    this.prevPlayState = this.state;
    this.state = GameState.PAUSED;
    this.sound.setEngine(false, 0, 0, false);
    this.menu.showPause(this.checkpoints.current?.name ?? null);
  }

  resume(): void {
    this.menu.hide();
    this.state = this.prevPlayState;
    this.input.requestLock();
  }

  complete(): void {
    this.state = GameState.MISSION_COMPLETE;
    this.input.exitLock();
    this.sound.setSiren(false);
    this.sound.setEngine(false, 0, 0, false);
    this.sound.missionComplete();
    this.hud.setVisible(false);
    const st = this.stats;
    const mins = Math.floor(this.time / 60), secs = Math.floor(this.time % 60);
    const spotted = st.spottedBeforeLockdown >= 0 ? st.spottedBeforeLockdown : st.timesSpotted;
    const [rating, note] = st.kills === 0 && st.bodiesFound === 0 && spotted <= 1
      ? ['DOUBLE-O', this.missionId === 3 ? 'No kills, no trail in the snow – Hale never saw winter coming.' : this.missionId === 2 ? 'No kills, barely a trace – the courier never knew what hit him.' : 'No kills, barely a trace – a ghost in a dinner jacket.']
      : st.kills >= 10 || (st.kills >= 5 && spotted >= 4)
        ? ['BLUNT INSTRUMENT', 'Effective. Loud. Headquarters would like a word.']
        : ['LICENSED TO KILL', 'Measured force – the job got done without burning the place down.'];
    markComplete(this.missionId, rating);
    if (this.missionId === 3) {
      const hale = this.guards.list.find((g) => g.spec.role === 'boss');
      this.menu.showFinale({
        'Mission time': `${mins}:${secs.toString().padStart(2, '0')}`,
        'Corvin Hale': hale && !hale.wasKilled ? 'Taken alive' : 'Eliminated',
        'Times spotted': String(st.timesSpotted),
        'Eliminations / knockouts': `${st.kills} / ${st.knockouts}`,
        'Headshots': String(st.headshots),
        'Bodies found by guards': String(st.bodiesFound),
        'Disguises used': String(this.disguise.changes),
        'Interceptors / turrets destroyed': `${st.vehiclesDestroyed} / ${st.turretsDestroyed}`,
      }, rating, note, !!hale && !hale.wasKilled);
      return;
    }
    if (this.missionId === 2) {
      this.menu.showComplete({
        'Mission time': `${mins}:${secs.toString().padStart(2, '0')}`,
        'Silas Marrow': 'Delivered alive to the speedboat',
        'Times spotted': String(st.timesSpotted),
        'Eliminations / knockouts': `${st.kills} / ${st.knockouts}`,
        'Headshots': String(st.headshots),
        'Bodies found by guards': String(st.bodiesFound),
        'Bodies hidden': String(st.bodiesHidden),
        'Disguises used': String(this.disguise.changes),
      }, rating, note);
      return;
    }
    this.menu.showComplete({
      'Mission time': `${mins}:${secs.toString().padStart(2, '0')}`,
      'Vera Lune': st.hostageRescued ? (this.companion.state === 'car' ? 'Rescued & extracted' : 'Rescued') : 'Not rescued',
      'Times spotted': String(st.timesSpotted),
      'Eliminations / knockouts': `${st.kills} / ${st.knockouts}`,
      'Headshots': String(st.headshots),
      'Bodies found by guards': String(st.bodiesFound),
      'Bodies hidden': String(st.bodiesHidden),
      'Cameras / lights disabled': `${st.camerasDisabled} / ${st.lightsShot}`,
      'Disguises used': String(this.disguise.changes),
      'Interceptors / turrets destroyed': `${st.vehiclesDestroyed} / ${st.turretsDestroyed}`,
      'Barricades smashed': String(st.barricadesSmashed),
    }, rating + (st.hostageRescued ? ' · WITH VERA LUNE' : ''), note);
  }

  fail(reason: string): void {
    if (this.state === GameState.GAME_OVER) return;
    this.state = GameState.GAME_OVER;
    this.input.exitLock();
    this.sound.setSiren(false);
    this.sound.setEngine(false, 0, 0, false);
    this.hud.setVisible(false);
    this.menu.showGameOver(reason, this.checkpoints.current?.name ?? null);
  }

  // ------------------------------------------------------------------ helpers used by systems
  playerFeet(): THREE.Vector3 { return this.playerInfo.feet; }
  playerIsTrespassing(): boolean { return !this.playerInfo.allowed || this.guards.lockdown; }

  resolveDynamicBlockers(x: number, z: number, r: number, y0: number, y1: number): [number, number] {
    [x, z] = this.guards.blockCircle(x, z, r, y0, y1);
    // the parked car is solid on foot
    if (!this.inCar && this.car.enabled) {
      const c = this.car;
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      for (const off of [-1.6, 0, 1.6]) {
        const cx = c.pos.x + fx * off, cz = c.pos.z + fz * off;
        const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz), rr = r + 1.05;
        if (d < rr && d > 1e-4 && y0 < c.pos.y + 1.3) { x = cx + (dx / d) * rr; z = cz + (dz / d) * rr; }
      }
    }
    return [x, z];
  }

  lightLevel(p: THREE.Vector3, indoors: boolean): number {
    if (this.level.daylight) return indoors ? 0.7 : 0.95;
    let l = indoors ? 0.3 : 0.22;
    for (const L of this.level.lights) {
      if (!L.on) continue;
      const dx = p.x - L.pos.x, dz = p.z - L.pos.z;
      const dy = L.light ? p.y - L.pos.y : 0;
      if (L.light && Math.abs(dy) > 7) continue;
      const d = Math.sqrt(dx * dx + dz * dz + (L.light ? dy * dy * 0.3 : 0));
      if (d < L.radius) l += 1 - d / L.radius;
    }
    return clamp(l, 0, 1);
  }

  distToRoad(p: THREE.Vector3): number {
    const r = this.level.road;
    let best = Infinity;
    for (let i = 0; i < r.length - 1; i++) best = Math.min(best, this.segDist(p, r[i], r[i + 1]).d);
    return best;
  }

  private segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): { d: number; t: number } {
    const abx = b.x - a.x, abz = b.z - a.z;
    const t = clamp(((p.x - a.x) * abx + (p.z - a.z) * abz) / (abx * abx + abz * abz), 0, 1);
    return { d: Math.hypot(a.x + abx * t - p.x, a.z + abz * t - p.z), t };
  }

  private roadParam(p: THREE.Vector3): number {
    const r = this.level.road;
    let best = Infinity, bs = 0, acc = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const len = r[i].distanceTo(r[i + 1]);
      const { d, t } = this.segDist(p, r[i], r[i + 1]);
      if (d < best) { best = d; bs = acc + t * len; }
      acc += len;
    }
    return bs;
  }

  private roadPoint(s: number): THREE.Vector3 {
    const r = this.level.road;
    let acc = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const len = r[i].distanceTo(r[i + 1]);
      if (s <= acc + len) return r[i].clone().lerp(r[i + 1], clamp((s - acc) / len, 0, 1));
      acc += len;
    }
    return r[r.length - 1].clone();
  }

  /** A point on the highway `ahead` metres from `from`, moving toward `to`. */
  roadPointToward(from: THREE.Vector3, to: THREE.Vector3, ahead: number): THREE.Vector3 {
    const a = this.roadParam(from), b = this.roadParam(to);
    const s = a + Math.sign(b - a) * Math.min(ahead, Math.abs(b - a));
    return this.roadPoint(s);
  }

  applyEMP(p: THREE.Vector3, r: number): void {
    this.sound.emp(p);
    this.particles.sparks(p, 40, 0x40c8ff, 10);
    let n = 0;
    for (const c of this.guards.cameras) if (c.pos.distanceTo(p) < r + 4) { c.emp(); n++; }
    for (const d of this.level.doors) {
      if (d.locked && d.pos.distanceTo(p) < r) { d.locked = false; d.led.color.setHex(0x30ff60); this.hud.toast(`${d.name} lock fried`); n++; }
    }
    for (const l of this.level.lights) {
      if (l.on && l.shootable && l.light && l.pos.distanceTo(p) < r * 0.7) { l.on = false; l.light.intensity = 0; if (l.bulb) (l.bulb.material as THREE.MeshBasicMaterial).color.setHex(0x111111); n++; }
    }
    this.enemies.emp(p, r);
    if (!n) this.hud.toast('EMP burst – nothing electronic in range');
  }

  /** Missile / vehicle explosion with splash damage. */
  explode(p: THREE.Vector3, radius: number, dmg: number): void {
    this.particles.explosion(p, radius > 0 ? 1.2 : 1);
    this.sound.explosion(p, radius > 0 ? 1.2 : 1);
    this.hud.flashWhite(0.12);
    this.noise.emit(p, 60, 'explosion', false);
    if (radius > 0) {
      this.enemies.splash(p, radius, dmg);
      for (const gd of this.guards.list) if (gd.alive && gd.pos.distanceTo(p) < radius) gd.die();
      if (!this.inCar && this.player.pos.distanceTo(p) < radius) this.player.damage(40 * (1 - this.player.pos.distanceTo(p) / radius));
    }
    if (this.inCar && this.car.pos.distanceTo(p) < 12) this.car.shake = 1;
  }

  // ------------------------------------------------------------------ vehicle transitions
  /** Dive-watch remote: the empty Spy-Car drives itself to the agent (boosting through a sealed gate). */
  summonCar(): void {
    const c = this.car;
    if (!c.enabled) { this.hud.toast(this.missionId === 3 ? 'Vera has the Spy-Car – she moves in the moment Hale is down' : 'No Spy-Car on this operation'); return; }
    if (c.autopilot) { c.autopilot = null; this.hud.toast('Spy-Car autopilot cancelled'); return; }
    if (c.health <= 0) { this.hud.toast('Spy-Car is wrecked'); return; }
    const P = this.player.pos;
    if (c.pos.distanceTo(P) < 14) { this.hud.toast('The Spy-Car is right here'); return; }
    if (this.missionId === 3) {
      c.summon(this.roadRoute(c.pos, P, 7), -1);
      this.sound.hackBeep();
      this.hud.toast('Watch uplink: Spy-Car on autopilot, coming to you');
      return;
    }
    const inFort = (p: THREE.Vector3) => p.z < 40 && p.z > -130 && Math.abs(p.x) < 60;
    const V = (x: number, z: number) => new THREE.Vector3(x, 0, z);
    const PARK = [V(0, 35), V(-8, 27), V(-14, 14)];          // through the gate, round the fountain
    const GATE_OUT = V(0, 50);
    const route: THREE.Vector3[] = [];
    const along = (from: THREE.Vector3, to: THREE.Vector3, stopShort = 0) => {
      const a = this.roadParam(from);
      let b = this.roadParam(to);
      if (stopShort && Math.abs(b - a) > stopShort) b -= Math.sign(b - a) * stopShort; // don't park on the agent
      const n = Math.max(1, Math.ceil(Math.abs(b - a) / 14));
      for (let i = 0; i <= n; i++) route.push(this.roadPoint(a + ((b - a) * i) / n));
    };
    const carIn = inFort(c.pos), plIn = inFort(P);
    let gateIdx = -1;
    if (plIn && carIn) {
      if (c.pos.z > 2 && c.pos.y > -1) { this.hud.toast('The Spy-Car is already in the courtyard'); return; }
      route.push(...PARK.slice(1));
    } else if (plIn) {
      along(c.pos, GATE_OUT);
      gateIdx = route.length;            // the next waypoint is past the gate
      route.push(...PARK);
    } else {
      if (carIn) { route.push(V(-8, 27), V(0, 35)); gateIdx = route.length; route.push(GATE_OUT.clone()); }
      along(carIn ? GATE_OUT : c.pos, P, 7);
    }
    // drop a first waypoint that is already behind / under the car
    while (route.length > 1 && route[0].distanceTo(c.pos) < 6) { route.shift(); if (gateIdx > 0) gateIdx--; }
    c.summon(route, gateIdx);
    this.sound.hackBeep();
    this.hud.toast(this.level.gate.enabled && !this.level.gate.destroyed && gateIdx >= 0
      ? 'Watch uplink: Spy-Car on autopilot – it will afterburn through the gate'
      : 'Watch uplink: Spy-Car on autopilot, coming to you');
  }

  /** Waypoints along the road polyline from `from` toward `to` (stopping `stopShort` metres before it). */
  roadRoute(from: THREE.Vector3, to: THREE.Vector3, stopShort = 0): THREE.Vector3[] {
    const route: THREE.Vector3[] = [];
    const a = this.roadParam(from);
    let b = this.roadParam(to);
    if (stopShort && Math.abs(b - a) > stopShort) b -= Math.sign(b - a) * stopShort;
    const n = Math.max(1, Math.ceil(Math.abs(b - a) / 14));
    for (let i = 0; i <= n; i++) route.push(this.roadPoint(a + ((b - a) * i) / n));
    while (route.length > 1 && route[0].distanceTo(from) < 6) route.shift();
    return route;
  }

  enterCar(silent = false): void {
    this.car.autopilot = null;
    this.interactions.dropAll();
    this.player.aiming = false; this.player.aimT = 0;
    this.transFrom.copy(this.camera.position);
    this.transFromQ.copy(this.camera.quaternion);
    this.transT = 0;
    this.state = GameState.PLAYING_VEHICLE;
    this.car.occupied = true;
    this.viewmodel.visible = false;
    if (!silent) this.sound.carDoor();
    const c = this.companion;
    if (c.following && c.pos.distanceTo(this.car.pos) < 16) {
      c.enterCar();
      this.car.model.passenger.root.visible = true;
      this.hud.toast('Vera Lune climbs in: "Missile racks are mine. Drive."');
    }
  }

  private exitCar(): void {
    const p = this.car.findExit();
    if (!p) { this.hud.toast('No room to exit here'); return; }
    if (Math.abs(this.car.speed) > 6) { this.hud.toast('Slow down to exit'); return; }
    this.state = GameState.PLAYING_FPS;
    this.car.occupied = false;
    this.car.setCombat(false);
    this.player.teleport(p.x, p.y, p.z, this.car.yaw);
    this.player.aiming = false;
    this.viewmodel.visible = true;
    this.camera.fov = 75; this.camera.updateProjectionMatrix();
    this.sound.carDoor();
    if (this.companion.state === 'car') {
      const q = this.car.findExit() ?? p;
      this.companion.exitCar(q.clone().add(new THREE.Vector3(0.6, 0, 0.6)));
      this.car.model.passenger.root.visible = false;
    }
  }

  // ------------------------------------------------------------------ loop
  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewmodel.setAspect(w / h);
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    const playing = this.state === GameState.PLAYING_FPS || this.state === GameState.PLAYING_VEHICLE;
    if (playing) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= FIXED_DT && n < 6) {
        this.step(FIXED_DT);
        this.input.clearEdges();
        this.acc -= FIXED_DT;
        n++;
      }
      if (n >= 6) this.acc = 0;
    } else this.input.clearEdges();
    this.render(dt);
    this.fpsFrames++; this.fpsT += dt;
    if (this.fpsT > 1) { this.hud.setFps(this.fpsFrames); this.fpsFrames = 0; this.fpsT = 0; }
  };

  private updatePlayerInfo(): void {
    const P = this.playerInfo;
    const inCar = this.inCar;
    P.inCar = inCar;
    P.active = this.player.health > 0;
    if (inCar) {
      P.feet.copy(this.car.pos);
      P.chest.copy(this.car.pos).y += 1.0;
      P.head.copy(this.car.pos).y += 1.3;
      P.stance = 1.4; P.crouch = false; P.speed = Math.abs(this.car.speed);
    } else {
      P.feet.copy(this.player.pos);
      P.crouch = this.player.crouching;
      P.chest.copy(this.player.pos).y += P.crouch ? 0.65 : 1.2;
      P.head.copy(this.player.pos).add(this.player.leanOffset).y += this.player.eyeHeight;
      P.chest.addScaledVector(this.player.leanOffset, 0.5);
      P.stance = P.crouch ? 0.55 : this.player.sprinting ? 1.15 : 1;
      P.speed = Math.hypot(this.player.vel.x, this.player.vel.z);
    }
    const zone = this.level.zones.at(P.feet.x, P.feet.y + 0.5, P.feet.z);
    P.zone = zone?.type ?? ZoneType.PUBLIC;
    P.light = this.lightLevel(P.chest, !!zone?.indoors);
    P.allowed = inCar ? P.zone === ZoneType.PUBLIC : this.disguise.allowed(P.zone);
    P.armed = !inCar && this.arsenal.armed && this.disguise.current === DisguiseType.SUIT;
    P.disguised = this.disguise.disguised && !this.disguise.compromised;
    P.dragging = !!this.interactions.dragging;
    P.visibleCrime = this.arsenal.crimeT > 0;
  }

  private step(dt: number): void {
    if (this.state !== GameState.PLAYING_FPS && this.state !== GameState.PLAYING_VEHICLE) return;
    this.time += dt;
    const inp = this.input;
    const allow = true; // pointer lock is requested; inputs only arrive while playing
    this.updatePlayerInfo();
    if (this.state === GameState.PLAYING_FPS) {
      this.player.update(dt, allow);
      this.arsenal.update(dt, allow);
      this.interactions.update(dt, allow);
      if (inp.wasPressed('KeyH') && !this.companion.disabled) this.companion.toggleHold();
      if (inp.wasPressed('KeyB')) this.summonCar();
      if (inp.wasPressed('KeyM') && this.sound.music) this.hud.toast(this.sound.music.toggle() ? 'Music on' : 'Music off');
      if (this.car.enabled) this.car.update(dt, false);
    } else {
      this.car.update(dt, true);
      this.player.pos.copy(this.car.pos);
      this.hud.setPrompt(Math.abs(this.car.speed) < 6 ? '<kbd>F</kbd>Exit Spy-Car' : '');
      this.hud.setProgress(null);
      if (inp.wasPressed('KeyF')) this.exitCar();
    }
    this.guards.update(dt);
    this.companion.update(dt);
    this.enemies.update(dt);
    this.mission.update(dt);
    this.updateDoors(dt);
    this.noise.update(dt);
    this.particles.update(dt);
    this.pickups.update(dt, this.time);
    this.footprints?.update(dt);
    this.updateWorldFx(dt);
    if (this.sound.music) {
      const action = this.guards.lockdown || this.guards.anyCombat || (this.inCar && Math.abs(this.car.speed) > 25 && this.mission.phase >= Phase.ESCAPE)
        || (this.missionId === 2 && this.mission.phase === Phase.INFILTRATE);
      const alert = this.guards.list.some((g) => g.conscious && g.state >= 1) || this.mission.hacking;
      this.sound.music.setIntensity(action ? 2 : alert ? 1 : 0);
    }
    if (this.player.health <= 0) this.fail('AGENT DOWN · THE SYNDICATE KEEPS ITS SECRETS');
    else if (this.car.enabled && this.car.health <= 0) { this.explode(this.car.pos, 0, 0); this.fail('SPY-CAR DESTROYED'); }
  }

  private updateDoors(dt: number): void {
    const officer = this.disguise.current === DisguiseType.OFFICER && !this.disguise.compromised;
    for (const d of this.level.doors) {
      let open = false;
      for (const gd of this.guards.list) if (gd.conscious && gd.pos.distanceTo(d.pos) < 3.2 && Math.abs(gd.pos.y - d.pos.y) < 2) { open = true; break; }
      const pd = this.player.pos.distanceTo(d.pos);
      if (pd < 3.2 && (!d.locked || officer)) open = true;
      if (this.companion.following && this.companion.pos.distanceTo(d.pos) < 3.2 && !d.locked) open = true;
      d.openT = clamp(d.openT + (open ? dt * 2 : -dt * 1.5), 0, 1);
      d.mesh.position.y = d.closedY + d.openT * (d.height - 0.2);
      d.collider.active = d.openT < 0.75;
      if (!d.locked) d.led.color.setHex(open ? 0x30ff60 : 0x208040);
      else d.led.color.setHex(officer && pd < 3.2 ? 0x30ff60 : 0xff2a2a);
    }
  }

  private updateWorldFx(dt: number): void {
    for (const s of this.level.searchlights) {
      const yaw = s.base + Math.sin(this.time * s.speed + s.phase) * 0.9;
      s.pivot.rotation.y = yaw;
      s.light.pos.set(s.origin.x + Math.sin(yaw) * 19, 0, s.origin.z + Math.cos(yaw) * 19);
    }
    const glow = this.level.mainframeGlow;
    glow.forEach((m, i) => {
      if (i < glow.length - 1) { m.rotation.z += dt * (0.5 + i * 0.3) * (this.mission.hacking ? 4 : 1); m.position.y = -5 + i * 1.1 + Math.sin(this.time * 2 + i) * 0.08; }
      else { m.rotation.y += dt * 1.5; m.rotation.x += dt * 0.7; }
    });
    // watch sonar (on foot)
    const sonar = !this.inCar && this.input.isDown('KeyT');
    this.guards.setHighlight(sonar);
    this.viewmodel.watch.draw(this.time, sonar ? this.guards.blips() : [], sonar);
    this.searchT += dt;
  }

  // ------------------------------------------------------------------ render
  private render(dt: number): void {
    const cam = this.camera;
    if (this.inCar || this.state === GameState.PLAYING_VEHICLE) {
      const [mdx] = this.input.takeMouse();
      this.car.applyCamera(cam, dt, mdx);
      if (this.transT < 1) {
        this.transT = Math.min(1, this.transT + dt / 0.7);
        const k = this.transT * this.transT * (3 - 2 * this.transT);
        const tp = cam.position.clone(), tq = cam.quaternion.clone();
        cam.position.lerpVectors(this.transFrom, tp, k);
        cam.quaternion.slerpQuaternions(this.transFromQ, tq, k);
      }
    } else if (this.state !== GameState.MENU || true) {
      this.player.applyCamera(cam);
      const w = this.arsenal.weapon;
      const zoom = w === 'tranq' ? 30 : w === 'sniper' ? 57 : w === 'rifle' ? 27 : w === 'shotgun' ? 16 : w === 'smg' ? 22 : 24;
      const fovT = 75 - zoom * this.player.aimT;
      if (Math.abs(cam.fov - fovT) > 0.05) { cam.fov = damp(cam.fov, fovT, 12, dt); cam.updateProjectionMatrix(); }
    }
    const zone = this.level.zones.at(cam.position.x, cam.position.y, cam.position.z);
    this.env.update(dt, this.time, cam, !!zone?.indoors || cam.position.y < -1);
    this.sound.setListener(cam.position, this.inCar ? this.car.yaw : this.player.yaw);

    const [mdx, mdy] = this.player.lastMouse;
    this.viewmodel.update(dt, {
      moving: this.player.moving, sprint: this.player.sprinting, crouch: this.player.crouching,
      mdx, mdy, watch: this.input.isDown('KeyT') && !this.inCar, time: this.time, grounded: this.player.grounded,
      ads: this.player.aimT, lean: this.player.lean, scoped: !this.inCar && this.arsenal.scoped,
    });
    this.updateHUD();

    this.renderer.clear();
    if (this.settings.bloom) this.composer.render(dt);
    else this.renderer.render(this.scene, cam);
    if (!this.inCar && this.viewmodel.visible && this.state !== GameState.MENU) {
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodel.scene, this.viewmodel.camera);
    }
  }

  private project(p: THREE.Vector3): { sx: number; sy: number; behind: boolean } {
    const v = p.clone().project(this.camera);
    const behind = v.z > 1;
    return { sx: (v.x * 0.5 + 0.5) * window.innerWidth, sy: (-v.y * 0.5 + 0.5) * window.innerHeight, behind };
  }

  private updateHUD(): void {
    if (this.state !== GameState.PLAYING_FPS && this.state !== GameState.PLAYING_VEHICLE) return;
    const hud = this.hud, P = this.playerInfo;
    hud.setObjectives(this.mission.objectives());
    const [dl, dc] = this.disguise.label();
    hud.setDisguise(this.guards.lockdown ? 'LOCKDOWN' : dl, this.guards.lockdown ? '#ff3b3b' : dc);
    const zoneTxt = ZONE_LABEL[P.zone] + (P.allowed || P.zone === ZoneType.PUBLIC ? '' : ' · NOT PERMITTED');
    hud.setZone(zoneTxt, P.allowed ? ZONE_COLOR[ZoneType.PUBLIC] : ZONE_COLOR[P.zone]);
    hud.setArcs(this.guards.arcs());
    const timer = this.mission.timer?.() ?? null;
    if (timer) hud.setHack(timer.p, timer.text);
    else hud.setHack(this.mission.hacking ? this.mission.hackProgress : null,
      `QUANTUM UPLINK ${Math.floor(this.mission.hackProgress * 100)}%` + (this.companion.following && this.companion.pos.distanceTo(this.level.mainframe) < 14 ? ' · VERA LUNE DECRYPTING ×2' : ' · STAY IN RANGE'));
    const comp = this.companion;
    hud.setCompanion(comp.rescued ? `VERA LUNE · ${comp.state === 'hold' ? 'HOLDING' : comp.state === 'car' ? 'ON BOARD' : 'FOLLOWING'} [H]` : null);

    // world markers
    const marks: { sx: number; sy: number; label: string; color: string }[] = [];
    const m = this.mission.marker();
    const camPos = this.camera.position;
    const add = (pos: THREE.Vector3, label: string, color: string) => {
      const pr = this.project(pos);
      if (pr.behind) return;
      const d = Math.round(pos.distanceTo(camPos));
      marks.push({ sx: clamp(pr.sx, 30, window.innerWidth - 30), sy: clamp(pr.sy, 60, window.innerHeight - 40), label: `${label} ${d}m`, color });
    };
    if (m) add(m.pos, m.label, '#d9a441');
    if (!comp.rescued && this.mission.phase >= Phase.INFILTRATE && comp.pos.distanceTo(camPos) < 45) add(comp.pos.clone().setY(comp.pos.y + 2), 'VERA LUNE', '#9fc6d9');
    hud.setMarkers(marks);

    if (this.inCar) {
      hud.setCrosshair(this.car.combat ? 'dot' : 'none');
      hud.setWeapon('', '', 0, false);
      hud.setScope(false);
      hud.setHealth(0, false);
      const w = this.car.weapons;
      hud.setVehicle({
        speed: Math.abs(this.car.speed) * 3.6, boost: this.car.boost, health: this.car.health / this.car.maxHealth,
        combat: this.car.combat, smokeCd: w.smokeCd / w.SMOKE_CD, oilCd: w.oilCd / w.OIL_CD, missileCd: w.missileCd / w.MISSILE_CD,
        ammo: Math.floor(w.ammo), locks: w.locks.length, view: this.car.hoodView ? 'HOOD' : 'CHASE', companion: comp.state === 'car',
      });
      hud.setLocks(w.locks.map((t) => this.project(t.pos)).filter((p) => !p.behind));
    } else {
      hud.setVehicle(null);
      hud.setLocks([]);
      hud.setCrosshair(this.player.aimT > 0.4 ? 'none' : this.arsenal.weapon === 'unarmed' || this.arsenal.weapon === 'gadget' ? 'dot' : 'cross');
      hud.setWeapon(this.arsenal.name, this.arsenal.ammoText, this.arsenal.slot, true, this.arsenal.slotExtra);
      hud.setScope(this.arsenal.scoped);
      hud.setHealth(this.player.health / this.player.maxHealth, true);
    }
  }
}
