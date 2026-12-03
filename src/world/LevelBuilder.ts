import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider, ColliderTag, CollisionWorld } from '../engine/Physics';
import { Tex, makeLabelTexture, makeGlowTexture } from '../engine/Textures';
import { mulberry32 } from '../engine/MathUtil';
import { Zone, ZoneMap, ZoneType } from './Zones';
import { NavGraph } from './NavGraph';
import { Destructible } from './Destructible';
import type { Role } from '../ai/Weapons';

// ------------------------------------------------------------------ level data types
export interface LevelLight {
  pos: THREE.Vector3; radius: number; light: THREE.PointLight | null; bulb: THREE.Mesh | null;
  on: boolean; shootable: boolean; base: number;
}
export interface Container { pos: THREE.Vector3; kind: 'dumpster' | 'closet'; capacity: number; bodies: number; lid?: THREE.Object3D; }
export interface Door {
  collider: Collider; mesh: THREE.Mesh; electronic: boolean; locked: boolean; openT: number; pos: THREE.Vector3;
  closedY: number; height: number; name: string; led: THREE.MeshBasicMaterial;
}
/** Waypoint of a scripted escape route; `jump` arcs the segment that ends here. */
export interface RunnerPoint { p: THREE.Vector3; jump?: boolean; }
export interface GuardSpec {
  pos: THREE.Vector3; yaw: number; type: 'guard' | 'officer'; enforcer: boolean; patrol: THREE.Vector3[]; name: string; role: Role;
  runner?: RunnerPoint[];
}
export interface CameraSpec { pos: THREE.Vector3; yaw: number; sweep: number; pitch: number; }
export interface Searchlight { pivot: THREE.Object3D; base: number; speed: number; phase: number; light: LevelLight; origin: THREE.Vector3; }

export interface Level {
  zones: ZoneMap;
  lights: LevelLight[];
  containers: Container[];
  doors: Door[];
  nav: NavGraph;
  guards: GuardSpec[];
  cameras: CameraSpec[];
  turrets: THREE.Vector3[];
  interceptorSpawns: { pos: THREE.Vector3; yaw: number }[];
  road: THREE.Vector3[];
  coverPoints: THREE.Vector3[];
  gate: Destructible;
  gateOpenVisual: THREE.Object3D;
  roadblocks: Destructible[];
  destructibles: Destructible[];
  searchlights: Searchlight[];
  playerStart: { pos: THREE.Vector3; yaw: number };
  carStart: { pos: THREE.Vector3; yaw: number };
  mainframe: THREE.Vector3;
  mainframeGlow: THREE.Mesh[];
  hostage: { pos: THREE.Vector3; yaw: number };
  extraction: THREE.Vector3;
  courtyardEntry: THREE.Vector3;
  alarmLights: THREE.PointLight[];
  boomBarrier: THREE.Object3D;
  /** Daytime operation (sun + shadows, no storm). */
  daylight?: boolean;
  /** Snowbound operation: fresh powder takes footprints. */
  snow?: boolean;
}

// ------------------------------------------------------------------ static geometry batching
type MatKey = string;

export class Batcher {
  protected geos = new Map<MatKey, THREE.BufferGeometry[]>();
  constructor(private mats: Record<MatKey, THREE.Material>) {}
  add(key: MatKey, geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    let arr = this.geos.get(key);
    if (!arr) { arr = []; this.geos.set(key, arr); }
    arr.push(g);
    if (g !== geo) geo.dispose();
  }
  flush(scene: THREE.Scene): void {
    for (const [k, arr] of this.geos) {
      const merged = mergeGeometries(arr, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, this.mats[k]);
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      arr.forEach((g) => g.dispose());
    }
    this.geos.clear();
  }
}

/** Box geometry with UVs in world metres / scale so textures tile consistently. */
function worldBox(w: number, h: number, d: number, s: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / s, uv.getY(i) * dims[f][1] / s);
  }
  return g;
}

export const TEX_SCALE: Record<string, number> = {
  asphalt: 8, concrete: 4, plaster: 3, tiles: 2.5, metal: 2, darkMetal: 2.5, wood: 1.5, rock: 9, grass: 7,
  crate: 0, carpet: 3, server: 0, trim: 2, wall: 4,
};

export function shaderCone(color: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float edge = pow(abs(dot(vN, vV)), 1.5); float a = uOpacity * pow(clamp(vUv.y, 0.0, 1.0), 1.6) * edge; gl_FragColor = vec4(uColor, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// ------------------------------------------------------------------ builder
export class LevelBuilder {
  protected mats: Record<MatKey, THREE.Material> = {};
  protected batch: Batcher;
  protected rnd = mulberry32(1337);
  protected lights: LevelLight[] = [];
  protected containers: Container[] = [];
  protected doors: Door[] = [];
  protected cover: THREE.Vector3[] = [];
  protected doorNodes: THREE.Vector3[] = [];
  protected destructibles: Destructible[] = [];
  protected tmpM = new THREE.Matrix4();

  constructor(protected scene: THREE.Scene, protected world: CollisionWorld) {
    const std = (map: THREE.Texture | null, o: THREE.MeshStandardMaterialParameters = {}) => {
      let m: THREE.Texture | null = null;
      if (map) { m = map.clone(); m.repeat.set(1, 1); m.needsUpdate = true; }
      return new THREE.MeshStandardMaterial({ map: m, roughness: 0.85, metalness: 0.05, ...o });
    };
    this.mats = {
      asphalt: std(Tex.asphalt(), { roughness: 0.32, metalness: 0.25, color: 0xc4c4c4 }),
      concrete: std(Tex.concrete(), { color: 0xa8a8a6, roughness: 0.55, metalness: 0.12 }),
      wall: std(Tex.concrete(), { color: 0x767878 }),
      plaster: std(Tex.plaster()),
      tiles: std(Tex.tiles(), { roughness: 0.35 }),
      metal: std(Tex.metal(), { metalness: 0.45, roughness: 0.45 }),
      darkMetal: std(Tex.darkMetal(), { metalness: 0.35, roughness: 0.55 }),
      wood: std(Tex.wood()),
      rock: std(Tex.rock(), { roughness: 0.95 }),
      grass: std(Tex.grass(), { roughness: 1 }),
      crate: std(Tex.crate()),
      carpet: std(Tex.carpet(), { roughness: 1 }),
      server: std(Tex.server(), { emissive: new THREE.Color(0x0a2a3a), emissiveIntensity: 1, emissiveMap: Tex.server() }),
      trim: std(null, { color: 0x2a1c14, roughness: 0.6 }),
      leather: std(null, { color: 0x3a1f1a, roughness: 0.5 }),
      black: std(null, { color: 0x0b0b0d, roughness: 0.6, metalness: 0.4 }),
      gold: std(null, { color: 0xb08a3a, metalness: 1, roughness: 0.35 }),
      white: std(null, { color: 0xd8d8d2 }),
      line: new THREE.MeshBasicMaterial({ color: 0xc9c4b0 }),
      yellow: new THREE.MeshBasicMaterial({ color: 0xc9a030 }),
      windowWarm: new THREE.MeshBasicMaterial({ color: 0xffb35a, fog: true }),
      neonRed: new THREE.MeshBasicMaterial({ color: 0xff2a3a }),
      neonCyan: new THREE.MeshBasicMaterial({ color: 0x20e0ff }),
      amber: new THREE.MeshBasicMaterial({ color: 0xffa020 }),
      screen: new THREE.MeshBasicMaterial({ color: 0x3ad0ff }),
      leaf: std(null, { color: 0x14241a, roughness: 1 }),
      trunk: std(null, { color: 0x2a1d14, roughness: 1 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x223040, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.5 }),
      water: new THREE.MeshStandardMaterial({ color: 0x1e3c4c, metalness: 0.15, roughness: 0.12 }),
      puddle: new THREE.MeshStandardMaterial({ color: 0x20262e, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    };
    this.batch = new Batcher(this.mats);
  }

  // ---------------------------------------------------------------- primitives
  /** Visual (batched) box. */
  protected vbox(key: MatKey, cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw = 0): void {
    const s = TEX_SCALE[key] ?? 0;
    const g = s > 0 ? worldBox(w, h, d, s) : new THREE.BoxGeometry(w, h, d);
    this.tmpM.makeRotationY(yaw).setPosition(cx, cy, cz);
    this.batch.add(key, g, this.tmpM);
  }

  /** Visual + collider box. */
  protected solid(key: MatKey | null, cx: number, cy: number, cz: number, w: number, h: number, d: number,
    yaw = 0, tag: ColliderTag = 'static', vision = true): Collider {
    if (key) this.vbox(key, cx, cy, cz, w, h, d, yaw);
    return this.world.add({ cx, cz, hx: w / 2, hz: d / 2, minY: cy - h / 2, maxY: cy + h / 2, yaw, tag, blocksVision: vision });
  }

  protected geo(key: MatKey, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    this.batch.add(key, g, m);
  }

  /** Wall along X at fixed z, with openings [a, b, top]. */
  protected wallX(key: MatKey, z: number, x0: number, x1: number, y0: number, y1: number, t: number, openings: [number, number, number][] = []): void {
    const ops = [...openings].sort((a, b) => a[0] - b[0]);
    let cur = x0;
    for (const [a, b, top] of ops) {
      if (a > cur) this.solid(key, (cur + a) / 2, (y0 + y1) / 2, z, a - cur, y1 - y0, t);
      if (top < y1) this.solid(key, (a + b) / 2, (top + y1) / 2, z, b - a, y1 - top, t);
      this.doorNodes.push(new THREE.Vector3((a + b) / 2, y0, z));
      this.doorNodes.push(new THREE.Vector3((a + b) / 2, y0, z + 1.4));
      this.doorNodes.push(new THREE.Vector3((a + b) / 2, y0, z - 1.4));
      cur = b;
    }
    if (x1 > cur) this.solid(key, (cur + x1) / 2, (y0 + y1) / 2, z, x1 - cur, y1 - y0, t);
  }

  /** Wall along Z at fixed x. */
  protected wallZ(key: MatKey, x: number, z0: number, z1: number, y0: number, y1: number, t: number, openings: [number, number, number][] = []): void {
    const ops = [...openings].sort((a, b) => a[0] - b[0]);
    let cur = z0;
    for (const [a, b, top] of ops) {
      if (a > cur) this.solid(key, x, (y0 + y1) / 2, (cur + a) / 2, t, y1 - y0, a - cur);
      if (top < y1) this.solid(key, x, (top + y1) / 2, (a + b) / 2, t, y1 - top, b - a);
      this.doorNodes.push(new THREE.Vector3(x, y0, (a + b) / 2));
      this.doorNodes.push(new THREE.Vector3(x + 1.4, y0, (a + b) / 2));
      this.doorNodes.push(new THREE.Vector3(x - 1.4, y0, (a + b) / 2));
      cur = b;
    }
    if (z1 > cur) this.solid(key, x, (y0 + y1) / 2, (cur + z1) / 2, t, y1 - y0, z1 - cur);
  }

  protected floor(key: MatKey, x0: number, x1: number, z0: number, z1: number, y: number): void {
    this.vbox(key, (x0 + x1) / 2, y + 0.01, (z0 + z1) / 2, x1 - x0, 0.02, z1 - z0);
  }

  /** Ground slab with rectangular holes – split into grid cells. */
  protected slab(key: MatKey, x0: number, x1: number, z0: number, z1: number, top: number, holes: [number, number, number, number][], visual = true): void {
    const xs = new Set([x0, x1]), zs = new Set([z0, z1]);
    for (const [a, b, c, d] of holes) { xs.add(a); xs.add(b); zs.add(c); zs.add(d); }
    const X = [...xs].filter((v) => v >= x0 && v <= x1).sort((a, b) => a - b);
    const Z = [...zs].filter((v) => v >= z0 && v <= z1).sort((a, b) => a - b);
    for (let i = 0; i < X.length - 1; i++) {
      for (let j = 0; j < Z.length - 1; j++) {
        const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2;
        if (holes.some(([a, b, c, d]) => cx > a && cx < b && cz > c && cz < d)) continue;
        const w = X[i + 1] - X[i], d = Z[j + 1] - Z[j];
        if (visual) this.vbox(key, cx, top - 1.5, cz, w, 3, d);
        this.world.add({ cx, cz, hx: w / 2, hz: d / 2, minY: top - 3, maxY: top, tag: 'ground' });
      }
    }
  }

  protected pointLight(x: number, y: number, z: number, color: number, intensity: number, dist: number, radius: number, shootable: boolean, bulb = true): LevelLight {
    intensity *= 6; // artistic gain (physically based units are dim at night)
    const l = new THREE.PointLight(color, intensity, dist * 1.2, 1.5);
    l.position.set(x, y, z);
    this.scene.add(l);
    let b: THREE.Mesh | null = null;
    if (bulb) {
      b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color }));
      b.position.set(x, y, z);
      this.scene.add(b);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(2.6);
      b.add(halo);
    }
    const ll: LevelLight = { pos: new THREE.Vector3(x, y, z), radius, light: l, bulb: b, on: true, shootable, base: intensity };
    this.lights.push(ll);
    return ll;
  }

  protected lamppost(x: number, z: number, color = 0xffb060): void {
    this.solid('darkMetal', x, 2.5, z, 0.25, 5, 0.25);
    this.vbox('darkMetal', x, 5.05, z, 0.9, 0.15, 0.4);
    this.pointLight(x, 4.8, z, color, 18, 22, 9, true);
  }

  protected crate(x: number, z: number, s = 1.6, yaw = 0, y = 0): void {
    this.solid('crate', x, y + s / 2, z, s, s, s, yaw);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.cover.push(new THREE.Vector3(x + dx * (s / 2 + 0.7), y, z + dz * (s / 2 + 0.7)));
  }

  protected dumpster(x: number, z: number, yaw = 0): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 1.4), new THREE.MeshStandardMaterial({ color: 0x1f3a2a, metalness: 0.3, roughness: 0.6 }));
    body.position.y = 0.7; g.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.1, 1.5), new THREE.MeshStandardMaterial({ color: 0x14241a, metalness: 0.5, roughness: 0.6 }));
    lid.position.set(0, 1.45, 0); g.add(lid);
    g.position.set(x, 0, z); g.rotation.y = yaw;
    this.scene.add(g);
    this.world.add({ cx: x, cz: z, hx: 1.2, hz: 0.7, minY: 0, maxY: 1.5, yaw, tag: 'container', blocksVision: true });
    this.containers.push({ pos: new THREE.Vector3(x, 0, z), kind: 'dumpster', capacity: 2, bodies: 0, lid });
    this.cover.push(new THREE.Vector3(x + Math.cos(yaw) * 0, 0, z + 1.6));
  }

  protected closet(x: number, z: number, yaw: number, y = 0): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.3, 0.75), this.mats.wood);
    body.position.y = 1.15; g.add(body);
    for (const s of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.66, 2.1, 0.04), this.mats.trim);
      door.position.set(s * 0.34, 1.15, 0.39); g.add(door);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03), this.mats.gold);
      knob.position.set(s * 0.06, 1.15, 0.42); g.add(knob);
    }
    g.position.set(x, y, z); g.rotation.y = yaw;
    this.scene.add(g);
    this.world.add({ cx: x, cz: z, hx: 0.7, hz: 0.38, minY: y, maxY: y + 2.3, yaw, tag: 'container' });
    this.containers.push({ pos: new THREE.Vector3(x + Math.sin(yaw) * 0.9, y, z + Math.cos(yaw) * 0.9), kind: 'closet', capacity: 1, bodies: 0 });
  }

  protected tree(x: number, z: number, s: number): void {
    this.geo('trunk', new THREE.CylinderGeometry(0.15 * s, 0.25 * s, 2 * s, 6), x, s, z);
    for (let i = 0; i < 3; i++) {
      this.geo('leaf', new THREE.ConeGeometry((1.8 - i * 0.45) * s, 2.4 * s, 7), x, (2.2 + i * 1.3) * s, z, 0, i, 0);
    }
    this.world.add({ cx: x, cz: z, hx: 0.3 * s, hz: 0.3 * s, minY: 0, maxY: 6 * s, blocksVision: false });
  }

  /** Instanced grass tufts and shrubs: two draw calls for thousands of plants. */
  protected grass(distToRoad: (x: number, z: number) => number): void {
    const blade = new THREE.PlaneGeometry(0.5, 0.55);
    blade.translate(0, 0.27, 0);
    const cross = mergeGeometries([blade.clone(), blade.clone().rotateY(Math.PI / 2)])!;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
    const N = 3500, NB = 500;
    const inst = new THREE.InstancedMesh(cross, mat, N);
    const bush = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.8, 0), new THREE.MeshStandardMaterial({ color: 0x1b2e1c, roughness: 1, flatShading: true }), NB);
    const m = new THREE.Object3D();
    const col = new THREE.Color();
    let n = 0, nb = 0;
    for (let i = 0; i < N * 4 && (n < N || nb < NB); i++) {
      const x = -115 + this.rnd() * 230, z = -225 + this.rnd() * 690;
      if (z > 96 && z < 144) continue;
      if (x > -62 && x < 62 && z > -132 && z < 42) continue;
      if (x > -40 && x < 40 && z > 328 && z < 382) continue;
      if (distToRoad(x, z) < 7.5) continue;
      const s = 0.6 + this.rnd() * 1.2;
      m.position.set(x, 0, z);
      m.rotation.set(0, this.rnd() * 6.28, 0);
      m.scale.set(s, s * (0.7 + this.rnd() * 0.8), s);
      m.updateMatrix();
      if (this.rnd() < 0.88) {
        if (n >= N) continue;
        inst.setMatrixAt(n, m.matrix);
        inst.setColorAt(n, col.setHSL(0.27 + this.rnd() * 0.08, 0.35, 0.13 + this.rnd() * 0.09));
        n++;
      } else if (nb < NB) {
        m.position.y = 0.3 * s;
        m.updateMatrix();
        bush.setMatrixAt(nb++, m.matrix);
      }
    }
    inst.count = n;
    bush.count = nb;
    this.scene.add(inst, bush);
  }

  protected rock(x: number, z: number, s: number, y = 0): void {
    this.geo('rock', new THREE.DodecahedronGeometry(1, 0), x, y + s * 0.4, z, this.rnd() * 3, this.rnd() * 3, 0, s * 1.3, s * 0.9, s * 1.1);
    this.world.add({ cx: x, cz: z, hx: s * 0.95, hz: s * 0.85, minY: y - 1, maxY: y + s * 1.1 });
  }

  protected label(text: string, x: number, y: number, z: number, yaw: number, w: number, color: string, bg = 'rgba(0,0,0,0)'): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4),
      new THREE.MeshBasicMaterial({ map: makeLabelTexture(text, color, bg), transparent: true, depthWrite: false }));
    m.position.set(x, y, z); m.rotation.y = yaw;
    this.scene.add(m);
    return m;
  }

  protected volumetricCone(len: number, radius: number, color: number, opacity: number): THREE.Mesh {
    const g = new THREE.ConeGeometry(radius, len, 24, 1, true);
    g.translate(0, -len / 2, 0); // apex at origin, opening downward along -Y
    const m = new THREE.Mesh(g, shaderCone(color, opacity));
    return m;
  }

  protected electronicDoor(name: string, cx: number, cz: number, width: number, y0: number, height: number, alongX: boolean): Door {
    const w = alongX ? width : 0.35, d = alongX ? 0.35 : width;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), this.mats.darkMetal);
    mesh.position.set(cx, y0 + height / 2, cz);
    this.scene.add(mesh);
    const led = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.35, 0.25), led);
    panel.position.set(cx + (alongX ? width / 2 + 0.4 : 0.3), y0 + 1.4, cz + (alongX ? 0.3 : width / 2 + 0.4));
    this.scene.add(panel);
    const col = this.world.add({ cx, cz, hx: w / 2, hz: d / 2, minY: y0, maxY: y0 + height, tag: 'door' });
    const door: Door = { collider: col, mesh, electronic: true, locked: true, openT: 0, pos: new THREE.Vector3(cx, y0, cz), closedY: y0 + height / 2, height, name, led };
    col.ref = door;
    this.doors.push(door);
    return door;
  }

  // ---------------------------------------------------------------- build
  build(): Level {
    const world = this.world;

    // ===== road polyline (coastal highway → fortress gate)
    const road = [
      new THREE.Vector3(0, 0, 452), new THREE.Vector3(0, 0, 385), new THREE.Vector3(0, 0, 322),
      new THREE.Vector3(40, 0, 272), new THREE.Vector3(40, 0, 212), new THREE.Vector3(12, 0, 168),
      new THREE.Vector3(0, 0, 146), new THREE.Vector3(0, 0, 95), new THREE.Vector3(0, 0, 44), new THREE.Vector3(0, 0, 22),
    ];
    const distToRoad = (x: number, z: number) => {
      let best = Infinity;
      for (let i = 0; i < road.length - 1; i++) {
        const a = road[i], b = road[i + 1];
        const abx = b.x - a.x, abz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
        best = Math.min(best, Math.hypot(a.x + abx * t - x, a.z + abz * t - z));
      }
      return best;
    };

    // ===== terrain
    // south (highway) plateau, chasm z∈[100,140], north (fortress) plateau with holes for vault/stairs/duct
    this.slab('grass', -120, 120, 140, 470, 0, []);
    const holes: [number, number, number, number][] = [
      [-20, 20, -100, -60], // vault
      [-3, 3, -60, -48],    // stairs
      [-44, -20, -91, -89], // vent duct
    ];
    this.slab('grass', -120, 120, -230, 100, 0, [[-60, 60, -130, 40]]);
    this.slab('concrete', -60, 60, -130, 40, 0, holes);

    // road surface
    for (let i = 0; i < road.length - 1; i++) {
      const a = road[i], b = road[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
      this.vbox('asphalt', cx, 0.025, cz, 12, 0.05, len + 0.5, yaw);
      // joint disc
      this.geo('asphalt', new THREE.CylinderGeometry(6, 6, 0.05, 20), b.x, 0.024, b.z);
      // markings
      const ux = dx / len, uz = dz / len;
      for (let s = 2; s < len - 2; s += 6) {
        this.vbox('line', a.x + ux * s, 0.055, a.z + uz * s, 0.18, 0.01, 2.4, yaw);
      }
      for (const side of [-1, 1]) {
        const ox = -uz * 5.6 * side, oz = ux * 5.6 * side;
        this.vbox('line', cx + ox, 0.055, cz + oz, 0.15, 0.01, len, yaw);
      }
    }

    // chasm cliff faces + bridge
    this.vbox('rock', 0, -25, 100.5 - 1, 240, 50, 2);
    this.vbox('rock', 0, -25, 139.5 + 1, 240, 50, 2);
    this.vbox('rock', 0, -48, 120, 240, 2, 40); // chasm floor
    this.vbox('water', 0, -46.5, 120, 240, 0.2, 40);
    this.solid('concrete', 0, -0.6, 120, 14, 1.2, 44, 0, 'ground'); // deck
    this.vbox('asphalt', 0, 0.02, 120, 12, 0.04, 44);
    for (const s of [-1, 1]) {
      this.solid('metal', s * 7.2, 0.6, 120, 0.3, 1.2, 44);
      // truss arches
      for (let z = 100; z <= 140; z += 4) {
        const h = 6 * Math.sin(((z - 100) / 40) * Math.PI) + 1;
        this.vbox('darkMetal', s * 7.3, h / 2, z, 0.3, h, 0.3);
      }
      for (let k = 0; k < 10; k++) {
        const z0 = 100 + k * 4, z1 = z0 + 4;
        const h0 = 6 * Math.sin(((z0 - 100) / 40) * Math.PI) + 1, h1 = 6 * Math.sin(((z1 - 100) / 40) * Math.PI) + 1;
        const len = Math.hypot(4, h1 - h0);
        this.geo('darkMetal', new THREE.BoxGeometry(0.4, 0.4, len), s * 7.3, (h0 + h1) / 2, (z0 + z1) / 2, -Math.atan2(h1 - h0, 4));
      }
      // piers
      this.vbox('concrete', s * 5, -24, 112, 2.5, 46, 2.5);
      this.vbox('concrete', s * 5, -24, 128, 2.5, 46, 2.5);
    }
    // bridge lights (amber neon strips)
    for (let z = 102; z <= 138; z += 6) for (const s of [-1, 1]) this.vbox('amber', s * 7.05, 1.25, z, 0.08, 0.06, 1.5);

    // world boundaries: cliff edge to the ocean (west), mountains (east), north/south rock
    this.vbox('rock', -121, -22, 110, 2, 48, 700);
    for (let z = -225; z < 470; z += 6) this.solid('concrete', -119.5, 0.45, z + 3, 0.8, 0.9, 6);
    world.add({ cx: -119.5, cz: 120, hx: 0.5, hz: 360, minY: 0, maxY: 12, blocksVision: false });
    for (let z = -230; z < 470; z += 28) {
      const h = 20 + this.rnd() * 30;
      this.solid('rock', 132 + this.rnd() * 6, h / 2 - 2, z + 14, 24, h, 30, this.rnd() * 0.3);
    }
    this.solid('rock', 0, 12, 478, 260, 30, 16);
    this.solid('rock', 0, 15, -238, 260, 36, 16);

    // scatter rocks & pines off-road
    for (let i = 0; i < 260; i++) {
      const x = -112 + this.rnd() * 225, z = -225 + this.rnd() * 690;
      if (z > 95 && z < 145) continue;
      if (x > -64 && x < 64 && z > -134 && z < 64) continue; // fortress & front apron
      if (distToRoad(x, z) < 11) continue;
      if (this.rnd() < 0.55) this.tree(x, z, 0.9 + this.rnd() * 0.8);
      else this.rock(x, z, 0.8 + this.rnd() * 2.2);
    }

    // puddles on the road and courtyard (mirror-like, cheap)
    for (let i = 0; i < 70; i++) {
      const seg = Math.floor(this.rnd() * (road.length - 1));
      const a = road[seg], b = road[seg + 1], t = this.rnd();
      const x = a.x + (b.x - a.x) * t + (this.rnd() - 0.5) * 9, z = a.z + (b.z - a.z) * t + (this.rnd() - 0.5) * 9;
      const r = 0.6 + this.rnd() * 1.6;
      this.geo('puddle', new THREE.CircleGeometry(r, 14), x, 0.06, z, -Math.PI / 2, 0, 0, 1, 1.0 + this.rnd(), 1);
    }
    for (let i = 0; i < 25; i++) this.geo('puddle', new THREE.CircleGeometry(0.8 + this.rnd() * 1.4, 14), -50 + this.rnd() * 100, 0.03, 2 + this.rnd() * 36, -Math.PI / 2);
    this.grass(distToRoad);

    // ===== tunnel (z 330..380) – the Extraction Tunnel
    this.wallZ('wall', -7.5, 330, 380, 0, 7, 1);
    this.wallZ('wall', 7.5, 330, 380, 0, 7, 1);
    this.solid('concrete', 0, 7.75, 355, 16, 1.5, 50);
    this.solid('rock', -24, 8, 355, 32, 16, 52);
    this.solid('rock', 24, 8, 355, 32, 16, 52);
    for (const z of [329.5, 380.5]) {
      this.vbox('concrete', 0, 8.5, z, 18, 3, 1.2);
      this.vbox('yellow', -6.9, 3, z, 0.3, 6, 1.25);
      this.vbox('yellow', 6.9, 3, z, 0.3, 6, 1.25);
    }
    for (let z = 334; z <= 376; z += 7) this.vbox('amber', 0, 6.95, z, 3, 0.08, 0.5);
    this.pointLight(0, 6.2, 355, 0xffa040, 30, 40, 12, false, false);
    this.label('EXTRACTION TUNNEL', 0, 9.2, 328.7, Math.PI, 10, '#ffb000');

    // extraction pad beyond the tunnel
    const extraction = new THREE.Vector3(0, 0, 420);
    this.label('◈ EXTRACTION ◈', 0, 4, 440, Math.PI, 10, '#20e0ff');

    // ===== checkpoint (x≈40, z≈240)
    this.solid('concrete', 51.5, 1.6, 240, 4, 3.2, 4);
    this.vbox('glass', 49.4, 2.1, 240, 0.1, 1.2, 3.2);
    this.vbox('darkMetal', 51.5, 3.35, 240, 4.6, 0.3, 4.6);
    this.label('CHECKPOINT', 51.5, 3.9, 237.6, Math.PI, 4, '#ff3a3a');
    const boom = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(12, 0.25, 0.25), new THREE.MeshStandardMaterial({ color: 0xd0d0d0 }));
    arm.position.x = -6; boom.add(arm);
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(1, 0.26, 0.26), new THREE.MeshBasicMaterial({ color: 0xcc1111 }));
      s.position.x = -1 - i * 2; boom.add(s);
    }
    boom.position.set(47, 1.1, 236);
    boom.rotation.z = -1.3; // raised during infiltration
    this.scene.add(boom);
    this.solid('darkMetal', 47, 0.55, 236, 0.5, 1.1, 0.5);
    this.pointLight(46, 5, 244, 0xffd9a0, 22, 26, 10, true);
    this.solid('darkMetal', 46, 2.5, 244.5, 0.25, 5, 0.25);
    // roadblock (active during escape)
    const roadblocks: Destructible[] = [];
    const mkBarricade = (x: number, z: number, kind: 'wood' | 'metal') => {
      const g = new THREE.Group();
      if (kind === 'wood') {
        for (let k = 0; k < 3; k++) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.3, 0.15), this.mats.wood);
          p.position.set(0, 0.4 + k * 0.4, 0); g.add(p);
        }
        for (const s of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.4, 1), this.mats.wood);
          leg.position.set(s * 1.6, 0.7, 0); leg.rotation.x = 0.3; g.add(leg);
        }
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.82, 0.08, 0.16), new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
        stripe.position.y = 1.2; g.add(stripe);
      } else {
        const b = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.3, 1), new THREE.MeshStandardMaterial({ color: 0x5a5f64, metalness: 0.4, roughness: 0.45 }));
        b.position.y = 0.65; g.add(b);
        for (let k = 0; k < 4; k++) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.32, 1.02), new THREE.MeshBasicMaterial({ color: k % 2 ? 0x111111 : 0xd4a020 }));
          s.position.set(-1.5 + k, 0.65, 0); g.add(s);
        }
      }
      g.position.set(x, 0, z);
      this.scene.add(g);
      const col = world.add({ cx: x, cz: z, hx: 1.9, hz: 0.5, minY: 0, maxY: 1.4, tag: 'destructible' });
      const d = new Destructible(kind, g, [col], kind === 'wood' ? 60 : 160, kind === 'wood' ? 0x6b4a2b : 0x5a5f64, false);
      roadblocks.push(d); this.destructibles.push(d);
    };
    mkBarricade(36, 232, 'wood'); mkBarricade(40, 232, 'metal'); mkBarricade(44, 232, 'wood');
    mkBarricade(-4, 60, 'wood'); mkBarricade(0, 60, 'wood'); mkBarricade(4, 60, 'wood');

    // ===== fortress outer walls (x -60..60, z -130..40), gate at z=40 x∈[-7,7]
    const WH = 7;
    this.wallX('wall', 40, -60.75, 60.75, 0, WH, 1.5, [[-7, 7, WH]]);
    this.wallX('wall', -130, -60.75, 60.75, 0, WH, 1.5);
    this.wallZ('wall', -60, -130, 40, 0, WH, 1.5);
    this.wallZ('wall', 60, -130, 40, 0, WH, 1.5);
    // crenellation + neon
    for (let x = -58; x <= 58; x += 4) { this.vbox('wall', x, WH + 0.4, 40, 2, 0.8, 1.5); this.vbox('wall', x, WH + 0.4, -130, 2, 0.8, 1.5); }
    this.vbox('neonRed', -20, 5.5, 40.8, 24, 0.08, 0.05);
    this.vbox('neonRed', 20, 5.5, 40.8, 24, 0.08, 0.05);
    this.label('SYNDICATE', 0, 9.3, 41.2, 0, 14, '#ff2a3a');
    this.vbox('wall', 0, 8.3, 40, 16, 2.6, 1.5); // gate lintel (cosmetic, above passable height)
    // gate: open visual (slid aside) + closed destructible
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.35, roughness: 0.5, map: Tex.darkMetal() });
    const mkGateLeaf = (cx: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(7, 6, 0.6), gateMat);
      m.position.set(cx, 3, 0);
      return m;
    };
    const gateOpen = new THREE.Group();
    gateOpen.add(mkGateLeaf(-10.5), mkGateLeaf(10.5));
    gateOpen.position.z = 38.8;
    this.scene.add(gateOpen);
    const gateClosed = new THREE.Group();
    gateClosed.add(mkGateLeaf(-3.5), mkGateLeaf(3.5));
    const stripeG = new THREE.Mesh(new THREE.BoxGeometry(14, 0.3, 0.62), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    stripeG.position.y = 4.5; gateClosed.add(stripeG);
    gateClosed.position.z = 40;
    this.scene.add(gateClosed);
    const gc = world.add({ cx: 0, cz: 40, hx: 7, hz: 0.4, minY: 0, maxY: 6, tag: 'gate' });
    const gate = new Destructible('gate', gateClosed, [gc], 300, 0x24272b, false);
    this.destructibles.push(gate);
    // gate floods
    this.pointLight(-9, 6.5, 43, 0xffc080, 20, 26, 10, false);
    this.pointLight(9, 6.5, 43, 0xffc080, 20, 26, 10, false);

    // guard towers + searchlights
    const searchlights: Searchlight[] = [];
    const towers: [number, number, number][] = [[-56, 36, 2.4], [56, 36, -2.4], [-56, -126, 0.8], [56, -126, -0.8]];
    for (const [tx, tz, base] of towers) {
      this.solid('wall', tx, 5.5, tz, 5, 11, 5);
      this.vbox('darkMetal', tx, 11.3, tz, 6, 0.4, 6);
      this.vbox('darkMetal', tx, 13.2, tz, 5.4, 0.3, 5.4);
      for (const [px, pz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) this.vbox('darkMetal', tx + px, 12.3, tz + pz, 0.2, 1.8, 0.2);
      const pivot = new THREE.Object3D();
      pivot.position.set(tx, 12.2, tz);
      const cone = this.volumetricCone(26, 6.5, 0xdfe8ff, 0.22);
      cone.rotation.x = -1.0; // tilt down & outward
      pivot.add(cone);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.35, 0.8, 12), new THREE.MeshBasicMaterial({ color: 0xeef4ff }));
      lamp.rotation.x = Math.PI / 2 - 1.0; pivot.add(lamp);
      this.scene.add(pivot);
      const ll: LevelLight = { pos: new THREE.Vector3(tx, 0, tz), radius: 6, light: null, bulb: null, on: true, shootable: false, base: 0 };
      this.lights.push(ll);
      searchlights.push({ pivot, base, speed: 0.35 + this.rnd() * 0.2, phase: this.rnd() * 6, light: ll, origin: new THREE.Vector3(tx, 12.2, tz) });
    }

    // ===== courtyard (public)
    // fountain
    this.solid('white', 0, 0.45, 22, 7, 0.9, 7);
    this.vbox('water', 0, 0.92, 22, 6.2, 0.04, 6.2);
    this.solid('white', 0, 1.8, 22, 1, 2, 1);
    this.vbox('gold', 0, 3.2, 22, 0.6, 0.9, 0.6);
    for (const c of [[-4.5, 22], [4.5, 22], [0, 17.5], [0, 26.5]]) this.cover.push(new THREE.Vector3(c[0], 0, c[1]));
    this.lamppost(-24, 8); this.lamppost(24, 8); this.lamppost(-24, 33); this.lamppost(24, 33);
    // guest parking canopy (east)
    this.solid('darkMetal', 46, 4.8, 21, 24, 0.4, 26, 0, 'static', false);
    for (const [px, pz] of [[35, 9], [57, 9], [35, 33], [57, 33]]) this.solid('darkMetal', px, 2.3, pz, 0.4, 4.6, 0.4);
    this.vbox('neonCyan', 46, 4.55, 8.1, 22, 0.06, 0.06);
    for (let z = 12; z <= 30; z += 6) this.vbox('line', 46, 0.03, z, 20, 0.01, 0.15);
    this.label('GUEST PARKING', 46, 5.5, 7.9, 0, 6, '#20e0ff');
    // parked limos (visual cover)
    for (const z of [27, 15]) {
      this.solid('black', 52, 0.75, z, 4.8, 1.1, 2.1);
      this.vbox('black', 52.3, 1.55, z, 2.6, 0.6, 1.9);
      this.vbox('glass', 52.3, 1.55, z, 2.62, 0.45, 1.92);
    }
    this.dumpster(-56.5, 33, 0); this.dumpster(-56.5, 26, 0);
    this.crate(-40, 14); this.crate(-38.2, 14.3, 1.6, 0.3); this.crate(-39, 14.2, 1.4, 0.1, 1.6);
    this.crate(28, 3); this.crate(-20, 3.5, 1.4); this.crate(14, 36, 1.6, 0.5);
    // inner divider z=0 (service gate at x -50..-42)
    this.wallX('wall', 0, -60, -30, 0, 5, 0.6, [[-50, -42, 5]]);
    this.wallX('wall', 0, 30, 60, 0, 5, 0.6);
    this.label('STAFF ONLY', -46, 4.2, 0.4, 0, 4, '#ffc22a');

    // ===== villa shell  x[-30,30] z[-70,0], height 5
    const VH = 5;
    this.wallX('plaster', 0, -30, 30, 0, VH, 0.6, [[-2.5, 2.5, 3.4]]);
    this.wallX('plaster', -70, -30, 30, 0, VH, 0.6, [[20, 24, 3]]);
    this.wallZ('plaster', -30, -70, 0, 0, VH, 0.6, [[-28, -24, 3]]);
    this.wallZ('plaster', 30, -70, 0, 0, VH, 0.6, [[-6, -2, 3]]);
    this.solid('trim', 0, VH + 0.2, -35, 61.2, 0.4, 71.2); // roof
    this.vbox('trim', 0, VH + 0.55, -35, 62, 0.3, 72);
    // facade dressing: columns, warm windows, neon sign
    for (const x of [-26, -18, -10, 10, 18, 26]) {
      this.vbox('white', x, VH / 2, 0.6, 0.8, VH, 0.6);
      if (Math.abs(x) > 12) this.vbox('windowWarm', x + 4, 2.6, 0.32, 2.2, 1.6, 0.02);
    }
    this.vbox('windowWarm', -6.5, 2.6, 0.32, 2.4, 1.6, 0.02);
    this.vbox('windowWarm', 6.5, 2.6, 0.32, 2.4, 1.6, 0.02);
    for (const z of [-12, -36, -50, -62]) {
      this.vbox('windowWarm', -30.32, 2.6, z, 0.02, 1.6, 2.4);
      this.vbox('windowWarm', 30.32, 2.6, z, 0.02, 1.6, 2.4);
    }
    this.vbox('neonRed', 0, 4.2, 0.4, 6, 0.08, 0.06);
    this.label('VILLA OBSIDIAN', 0, 6.4, 0.7, 0, 9, '#ffb35a');

    // interior walls
    const IH = VH, T = 0.3;
    this.wallZ('plaster', -12, -70, 0, 0, IH, T, [[-8, -4, 3], [-32, -28, 3]]);
    this.wallZ('plaster', 12, -70, 0, 0, IH, T, [[-12, -8, 3], [-40, -36, 3], [-58, -54, 3]]);
    this.wallX('plaster', -20, -12, 12, 0, IH, T, [[-2, 2, 3]]);
    this.wallX('plaster', -44, -12, 12, 0, IH, T, [[-2.5, 2.5, 3.2]]);
    this.wallX('plaster', -40, -30, -12, 0, IH, T, [[-22, -18, 3]]);
    this.wallX('plaster', -30, 12, 30, 0, IH, T, [[20, 24, 3]]);
    this.wallX('plaster', -50, 12, 30, 0, IH, T, [[20, 24, 3]]);

    // floors
    this.floor('tiles', -12, 12, -20, 0, 0.0);      // lobby
    this.floor('carpet', -12, 12, -44, -20, 0.0);   // hall
    this.floor('tiles', -30, -12, -40, 0, 0.0);     // kitchen
    this.floor('wood', -30, -12, -70, -40, 0.0);    // archive
    this.floor('concrete', 12, 30, -30, 0, 0.0);    // security
    this.floor('concrete', 12, 30, -50, -30, 0.0);  // hostage
    this.floor('carpet', 12, 30, -70, -50, 0.0);    // lounge
    this.floor('concrete', -12, -3, -70, -44, 0.0); // stairwell (around the stair hole)
    this.floor('concrete', 3, 12, -70, -44, 0.0);
    this.floor('concrete', -3, 3, -48, -44, 0.0);
    this.floor('concrete', -3, 3, -70, -60, 0.0);

    // --- lobby furniture
    this.solid('trim', 6, 0.55, -7, 4.5, 1.1, 1.2);
    this.vbox('gold', 6, 1.12, -7, 4.6, 0.05, 1.3);
    this.solid('leather', -7, 0.4, -12, 3.2, 0.8, 1.2);
    this.solid('leather', -7, 0.4, -6, 3.2, 0.8, 1.2);
    for (const [px, pz] of [[-10.8, -1.2], [10.8, -1.2], [-10.8, -18.8], [10.8, -18.8]]) {
      this.solid('white', px, 0.45, pz, 0.8, 0.9, 0.8);
      this.geo('leaf', new THREE.SphereGeometry(0.7, 8, 6), px, 1.4, pz);
    }
    this.pointLight(0, 4.3, -10, 0xffd4a0, 16, 20, 9, true);
    this.cover.push(new THREE.Vector3(6, 0, -5.6), new THREE.Vector3(-7, 0, -9));
    // --- hall
    this.solid('trim', 0, 0.42, -32, 7, 0.84, 2.2);
    for (let k = -3; k <= 3; k += 1.5) { this.solid('leather', k, 0.45, -30.3, 0.6, 0.9, 0.6); this.solid('leather', k, 0.45, -33.7, 0.6, 0.9, 0.6); }
    this.solid('trim', -10.8, 0.55, -27, 1.2, 1.1, 8);  // bar counter
    this.vbox('gold', -10.8, 1.12, -27, 1.3, 0.05, 8.1);
    this.vbox('neonCyan', -11.8, 2.2, -27, 0.05, 0.06, 7);
    this.pointLight(0, 4.3, -32, 0xffc890, 15, 20, 9, true);
    this.cover.push(new THREE.Vector3(0, 0, -29.5), new THREE.Vector3(0, 0, -34.5));
    // --- kitchen / staff
    this.solid('metal', -26, 0.5, -38.9, 6, 1, 1.4);
    this.solid('metal', -29, 1.0, -14, 1.2, 2, 6);
    this.solid('wood', -20, 0.42, -18, 3.4, 0.84, 2.2);
    this.closet(-29.3, -33, Math.PI / 2);
    this.pointLight(-21, 4.3, -20, 0xfff0d0, 12, 18, 8, true);
    // --- archive (shelves w/ gaps)
    for (const z of [-46, -52, -58, -64]) {
      this.solid('wood', -24, 1.25, z, 8, 2.5, 0.8);
      this.vbox('crate', -24, 2.6, z, 7.5, 0.2, 0.7);
    }
    this.closet(-29.3, -68, Math.PI / 2);
    this.pointLight(-21, 4.3, -55, 0xffd090, 10, 18, 8, true);
    // --- security office
    this.solid('darkMetal', 24, 0.45, -14, 4.5, 0.9, 1.4);
    for (let k = -1; k <= 1; k++) {
      this.vbox('black', 24 + k * 1.4, 1.3, -14.4, 1.2, 0.8, 0.1);
      this.vbox('screen', 24 + k * 1.4, 1.3, -14.33, 1.05, 0.65, 0.02);
    }
    for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) this.vbox('screen', 29.6, 2.2 + r * 1, -24 + k * 1.6, 0.04, 0.8, 1.4);
    this.solid('darkMetal', 29.2, 1.2, -6, 1, 2.4, 3);
    this.closet(29.3, -26.5, -Math.PI / 2);
    this.pointLight(21, 4.3, -15, 0xc0d8ff, 12, 18, 8, true);
    // --- hostage room
    this.solid('wood', 17, 0.42, -42, 2.4, 0.84, 1.4);
    this.crate(28, -33, 1.4); this.crate(14.5, -48, 1.4);
    this.pointLight(22, 4.0, -42, 0xff9a50, 10, 14, 7, true);
    // --- lounge
    this.solid('leather', 17, 0.4, -64, 1.2, 0.8, 4);
    this.solid('trim', 21, 0.35, -64, 2, 0.7, 2);
    this.solid('trim', 27, 0.55, -55, 4, 1.1, 1);
    this.vbox('neonRed', 27, 2.4, -50.3, 4, 0.06, 0.05);
    this.closet(29.3, -66, -Math.PI / 2);
    this.pointLight(21, 4.3, -60, 0xff8070, 12, 18, 8, true);
    // --- stairwell & stairs down to the vault
    for (const s of [-1, 1]) this.solid('metal', s * 3.2, 0.5, -54, 0.12, 1.0, 12);
    this.solid('metal', 0, 0.5, -60.1, 6.5, 1.0, 0.12);
    for (let i = 0; i < 12; i++) {
      const top = -0.5 * (i + 1);
      this.solid('concrete', 0, (top - 7) / 2, -48.5 - i, 6, top + 7, 1, 0, 'ground');
    }
    for (const s of [-1, 1]) this.solid('wall', s * 3.15, -3.5, -54, 0.3, 7, 12);
    this.pointLight(0, 4.2, -52, 0xbfd0ff, 10, 18, 8, true);
    this.label('RESTRICTED', 0, 3.8, -43.8, 0, 3.5, '#ff3a3a');

    // ===== vault (y -6..-1)
    const VY = -6;
    this.solid('concrete', 0, VY - 0.5, -80, 40, 1, 40, 0, 'ground');
    this.solid('concrete', 0, -0.5, -80, 40, 1, 40, 0, 'ground'); // ceiling + floor above
    this.wallZ('wall', -20.2, -100, -60, VY, -1, 0.4, [[-91, -89, VY + 1.65]]);
    this.wallZ('wall', 20.2, -100, -60, VY, -1, 0.4);
    this.wallX('wall', -100.2, -20, 20, VY, -1, 0.4);
    this.wallX('wall', -59.8, -20, 20, VY, -1, 0.4, [[-3, 3, -1]]);
    this.floor('darkMetal', -20, 20, -100, -60, VY);
    // blast door at the vault entrance (electronic)
    const vaultDoor = this.electronicDoor('VAULT BLAST DOOR', 0, -60.4, 6, VY, 5, true);
    this.label('VAULT · AUTHORIZED OFFICERS', 0, -1.6, -59.4, 0, 5, '#ffc22a');
    // server racks
    for (const x of [-14, -8, 8, 14]) for (const z of [-68, -76, -92]) {
      this.solid('server', x, VY + 1.3, z, 1.2, 2.6, 4);
      this.cover.push(new THREE.Vector3(x + 1.3, VY, z), new THREE.Vector3(x - 1.3, VY, z));
    }
    // quantum mainframe
    const mainframe = new THREE.Vector3(0, VY, -84);
    this.solid('darkMetal', 0, VY + 0.3, -84, 6, 0.6, 6);
    this.solid('server', 0, VY + 2.6, -84, 3, 4.4, 3);
    const glow: THREE.Mesh[] = [];
    for (let k = 0; k < 4; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.06, 8, 40), new THREE.MeshBasicMaterial({ color: 0x20e0ff }));
      ring.rotation.x = Math.PI / 2; ring.position.set(0, VY + 1 + k * 1.1, -84);
      this.scene.add(ring); glow.push(ring);
    }
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshBasicMaterial({ color: 0x9ff4ff, wireframe: true }));
    core.position.set(0, VY + 5.6, -84); this.scene.add(core); glow.push(core);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      this.vbox('black', Math.cos(a) * 4.5, VY + 0.08, -84 + Math.sin(a) * 4.5, 0.25, 0.16, 3, -a);
    }
    this.label('QUANTUM MAINFRAME', 0, VY + 4.6, -82.4, 0, 5, '#20e0ff');
    this.solid('darkMetal', 4, VY + 0.5, -79.5, 2.2, 1, 1); // uplink terminal
    this.vbox('screen', 4, VY + 1.2, -79.9, 1.8, 0.8, 0.05);
    this.pointLight(-10, -1.6, -80, 0x30d8ff, 14, 22, 9, true);
    this.pointLight(10, -1.6, -80, 0x30d8ff, 14, 22, 9, true);

    // ===== vent duct: staff yard (x=-44) → vault west wall (x=-20), crawl only
    for (let i = 0; i < 12; i++) {
      const x0 = -44 + i * 2, cx = x0 + 1;
      const f = -0.5 * (i + 1);
      this.solid('darkMetal', cx, f - 0.5, -90, 2, 1, 2.4, 0, 'ground');
      const cb = f + 1.65;
      const ct = cb < 0 ? 0 : cb + 0.4;
      this.solid('darkMetal', cx, (cb + ct) / 2, -90, 2, ct - cb, 2.4);
      for (const s of [-1, 1]) this.solid('darkMetal', cx, (f - 1 + Math.max(ct, 0)) / 2, -90 + s * 1.15, 2, Math.max(ct, 0) - (f - 1), 0.3);
    }
    // removed grate lying beside the opening
    this.vbox('metal', -45.6, 0.03, -92.2, 1.1, 0.05, 2, 0.4);
    for (let k = -2; k <= 2; k++) this.vbox('darkMetal', -45.6 + k * 0.2, 0.06, -92.2, 0.04, 0.04, 1.9, 0.4);
    this.label('VENT', -44.3, 1.7, -90, -Math.PI / 2, 1.6, '#9a988f');
    this.pointLight(-40, -3.2, -90, 0x30ffa0, 3, 8, 2, false, false);

    // ===== staff yard (x -60..-30, z -130..0)
    this.solid('wall', -53, 1.75, -50, 10, 3.5, 18);
    this.vbox('darkMetal', -53, 3.6, -50, 11, 0.3, 19);
    this.vbox('windowWarm', -47.98, 2, -46, 0.02, 1, 2);
    this.crate(-36, -40); this.crate(-36, -42, 1.4, 0.4); this.crate(-52, -80); this.crate(-50.4, -80.6, 1.4); this.crate(-55, -110);
    this.crate(-36, -124, 1.6, 0.6); this.crate(-48, -18); this.crate(-56, -66, 1.4);
    this.dumpster(-34, -14, Math.PI / 2);
    this.dumpster(-57, -96, Math.PI / 2);
    this.solid('darkMetal', -56, 1, -30, 3, 2, 2); // generator
    this.lamppost(-45, -60, 0xd0ffe0);
    // electronic door staff yard → back terrace
    this.wallZ('wall', -30, -130, -70, 0, 5, 0.6, [[-102, -98, 5]]);
    const terraceDoor = this.electronicDoor('SERVICE LOCK', -30, -100, 4, 0, 3.4, false);
    this.vbox('wall', -30, 4.2, -100, 0.6, 1.6, 4);
    world.add({ cx: -30, cz: -100, hx: 0.3, hz: 2, minY: 3.4, maxY: 5 });

    // ===== back terrace (hostile)
    this.vbox('concrete', 15, 0.02, -105, 16, 0.02, 16);
    const pad = new THREE.Mesh(new THREE.RingGeometry(5, 5.6, 40), new THREE.MeshBasicMaterial({ color: 0xd9a441 }));
    pad.rotation.x = -Math.PI / 2; pad.position.set(15, 0.05, -105); this.scene.add(pad);
    this.label('H', 15, 0.06, -105, 0, 6, '#d9a441').rotation.set(-Math.PI / 2, 0, 0);
    this.crate(-10, -118); this.crate(-8.4, -118.3, 1.4); this.crate(40, -90); this.crate(40, -92, 1.4, 0.3);
    this.dumpster(-24, -126, 0);
    this.lamppost(0, -95, 0xd0e0ff);
    // ===== east yard (hostile)
    this.solid('black', 46, 1.3, -40, 3, 2.6, 7);
    this.vbox('darkMetal', 46, 2.8, -37, 3, 0.6, 1);
    this.crate(36, -20); this.crate(36, -60); this.crate(54, -62, 1.4); this.crate(52, -10);
    this.lamppost(45, -25, 0xd0e0ff);

    // alarm beacons (red, off until lockdown)
    const alarmLights: THREE.PointLight[] = [];
    for (const [ax, ay, az] of [[0, 6.5, 2], [-30, 6, -40], [0, -1.5, -64], [45, 6, -65]]) {
      const l = new THREE.PointLight(0xff1a1a, 0, 30, 1.5);
      l.position.set(ax, ay, az); this.scene.add(l); alarmLights.push(l);
    }

    // ===== zones
    const indoor = true;
    const zones: Zone[] = [
      { name: 'Ventilation Duct', type: ZoneType.TRESPASS, x0: -44.5, x1: -19.5, z0: -91.5, z1: -88.5, y0: -7, y1: 1.6, indoors: indoor },
      { name: 'Underground Vault', type: ZoneType.HOSTILE, x0: -21, x1: 21, z0: -101, z1: -59.6, y0: -8, y1: -0.6, indoors: indoor },
      { name: 'Stairs', type: ZoneType.HOSTILE, x0: -3.5, x1: 3.5, z0: -60, z1: -47.6, y0: -8, y1: 1, indoors: indoor },
      { name: 'Security Office', type: ZoneType.HOSTILE, x0: 12, x1: 30, z0: -30, z1: 0, y0: -1, y1: 6, indoors: indoor },
      { name: 'Holding Room', type: ZoneType.HOSTILE, x0: 12, x1: 30, z0: -50, z1: -30, y0: -1, y1: 6, indoors: indoor },
      { name: 'Officers\' Lounge', type: ZoneType.HOSTILE, x0: 12, x1: 30, z0: -70, z1: -50, y0: -1, y1: 6, indoors: indoor },
      { name: 'Stairwell', type: ZoneType.HOSTILE, x0: -12, x1: 12, z0: -70, z1: -44, y0: -1, y1: 6, indoors: indoor },
      { name: 'Lobby', type: ZoneType.TRESPASS, x0: -12, x1: 12, z0: -20, z1: 0, y0: -1, y1: 6, indoors: indoor },
      { name: 'Grand Hall', type: ZoneType.TRESPASS, x0: -12, x1: 12, z0: -44, z1: -20, y0: -1, y1: 6, indoors: indoor },
      { name: 'Staff Kitchen', type: ZoneType.TRESPASS, x0: -30, x1: -12, z0: -40, z1: 0, y0: -1, y1: 6, indoors: indoor },
      { name: 'Archive', type: ZoneType.TRESPASS, x0: -30, x1: -12, z0: -70, z1: -40, y0: -1, y1: 6, indoors: indoor },
      { name: 'Staff Yard', type: ZoneType.TRESPASS, x0: -60, x1: -30, z0: -130, z1: 0, y0: -1, y1: 20, indoors: false },
      { name: 'Helipad Terrace', type: ZoneType.HOSTILE, x0: -30, x1: 60, z0: -130, z1: -70, y0: -1, y1: 20, indoors: false },
      { name: 'Security Yard', type: ZoneType.HOSTILE, x0: 30, x1: 60, z0: -70, z1: 0, y0: -1, y1: 20, indoors: false },
      { name: 'Courtyard', type: ZoneType.PUBLIC, x0: -60, x1: 60, z0: 0, z1: 40, y0: -1, y1: 20, indoors: false },
      { name: 'Extraction Tunnel', type: ZoneType.PUBLIC, x0: -8, x1: 8, z0: 330, z1: 380, y0: -1, y1: 7, indoors: indoor },
    ];

    this.batch.flush(this.scene);

    // ===== navigation graph
    const nav = new NavGraph();
    const fits = (x: number, y: number, z: number) => {
      const g = world.groundHeight(x, z, y + 0.6, 0.3);
      if (Math.abs(g - y) > 0.15) return false;
      return !world.overlapsCircle(x, z, 0.5, y + 0.4, y + 1.7);
    };
    const S = 3;
    for (let x = -58.5; x <= 58.5; x += S) for (let z = -128.5; z <= 58; z += S) {
      if (fits(x, 0, z)) nav.addNode(new THREE.Vector3(x, 0, z));
    }
    for (let x = -18; x <= 18; x += S) for (let z = -98.5; z <= -62; z += S) {
      if (fits(x, VY, z)) nav.addNode(new THREE.Vector3(x, VY, z));
    }
    for (const p of this.doorNodes) if (fits(p.x, p.y, p.z)) nav.addNode(p);
    nav.autoLink(world, 4.6);
    // stairs: manual chain
    const top = nav.addNode(new THREE.Vector3(0, 0, -46.5));
    const mid = nav.addNode(new THREE.Vector3(0, -3, -53.5));
    const bot = nav.addNode(new THREE.Vector3(0, VY, -61.5));
    const inV = nav.addNode(new THREE.Vector3(0, VY, -64));
    nav.link(top, mid); nav.link(mid, bot); nav.link(bot, inV);
    for (const n of [top, inV]) {
      for (const j of nav.near(nav.nodes[n].x, nav.nodes[n].z, 1)) {
        if (j !== n && j !== mid && j !== bot && nav.nodes[j].distanceTo(nav.nodes[n]) < 5 && NavGraph.walkable(world, nav.nodes[n], nav.nodes[j])) nav.link(n, j);
      }
    }

    // ===== guards
    const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
    const guards: GuardSpec[] = [
      { name: 'Courtyard Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-18, 30), yaw: Math.PI / 2, patrol: [V(-18, 30), V(18, 30), V(18, 10), V(-18, 10)] },
      { name: 'Service Gate', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-46, 4), yaw: Math.PI, patrol: [] },
      { name: 'Gate Sentry', role: 'heavy', type: 'guard', enforcer: false, pos: V(10, 46), yaw: Math.PI, patrol: [] },
      { name: 'Yard Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-44, -8), yaw: 0, patrol: [V(-44, -8), V(-42, -62), V(-48, -118), V(-38, -62)] },
      { name: 'Vent Watch', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-36, -75), yaw: -Math.PI / 2, patrol: [V(-36, -75), V(-36, -110)] },
      { name: 'Lobby Guard', role: 'smg', type: 'guard', enforcer: false, pos: V(5, -13), yaw: Math.PI, patrol: [] },
      { name: 'Kitchen Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-24, -8), yaw: 0, patrol: [V(-24, -8), V(-17, -30), V(-18.5, -49), V(-17, -30)] },
      { name: 'Hall Enforcer', role: 'rifleman', type: 'guard', enforcer: true, pos: V(-7, -24), yaw: 0, patrol: [V(-7, -24), V(7, -24), V(7, -41), V(-7, -41)] },
      { name: 'Security Chief', role: 'officer', type: 'officer', enforcer: false, pos: V(24, -16), yaw: 0, patrol: [] },
      { name: 'Holding Guard', role: 'heavy', type: 'guard', enforcer: false, pos: V(16, -45), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Lounge Officer', role: 'officer', type: 'officer', enforcer: false, pos: V(23, -62), yaw: Math.PI / 2, patrol: [V(23, -62), V(16, -57)] },
      { name: 'Stair Guard', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-7, -51), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Vault Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-17, -64, VY), yaw: 0, patrol: [V(-17, -64, VY), V(17, -64, VY), V(17, -97, VY), V(-17, -97, VY)] },
      { name: 'Vault Commander', role: 'officer', type: 'officer', enforcer: true, pos: V(5, -78, VY), yaw: Math.PI, patrol: [V(5, -78, VY), V(-5, -78, VY), V(-5, -90, VY), V(5, -90, VY)] },
      { name: 'Terrace Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-22, -110), yaw: 0, patrol: [V(-22, -110), V(50, -112), V(50, -78), V(-10, -78)] },
      { name: 'Security Yard', role: 'heavy', type: 'guard', enforcer: false, pos: V(42, -10), yaw: 0, patrol: [V(42, -10), V(42, -64)] },
      { name: 'Checkpoint A', role: 'rifleman', type: 'guard', enforcer: false, pos: V(49, 236), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Checkpoint B', role: 'smg', type: 'guard', enforcer: false, pos: V(31.5, 244), yaw: Math.PI / 2, patrol: [] },
      { name: 'Tower Marksman W', role: 'sniper', type: 'guard', enforcer: false, pos: V(-56, 36, 11.5), yaw: 2.4, patrol: [] },
      { name: 'Tower Marksman E', role: 'sniper', type: 'guard', enforcer: false, pos: V(56, 36, 11.5), yaw: -2.4, patrol: [] },
      { name: 'Vault Heavy', role: 'heavy', type: 'guard', enforcer: false, pos: V(-12, -84, VY), yaw: -Math.PI / 2, patrol: [V(-12, -84, VY), V(-12, -72, VY)] },
      { name: 'Back Tower Marksman', role: 'sniper', type: 'guard', enforcer: false, pos: V(56, -126, 11.5), yaw: -0.8, patrol: [] },
    ];

    // V(x, z, y): security cameras mounted in room corners, yaw = centre of sweep
    const cameras: CameraSpec[] = [
      { pos: V(-30.8, -1.0, 4.5), yaw: Math.PI / 4, sweep: 0.7, pitch: -0.35 },     // staff yard
      { pos: V(11.6, -0.6, 4.3), yaw: Math.PI / 4, sweep: 0.6, pitch: -0.4 },       // lobby
      { pos: V(-11.6, -43.4, 4.3), yaw: -Math.PI * 0.75, sweep: 0.6, pitch: -0.4 }, // grand hall
      { pos: V(19.6, -60.6, -1.4), yaw: Math.PI / 4, sweep: 0.6, pitch: -0.35 },    // vault
      { pos: V(-29.4, -71, 4.5), yaw: -Math.PI / 4, sweep: 0.8, pitch: -0.3 },      // terrace
    ];

    return {
      zones: new ZoneMap(zones),
      lights: this.lights,
      containers: this.containers,
      doors: this.doors,
      nav,
      guards,
      cameras,
      turrets: [V(56, 258), V(26, 196), V(-16, 160), V(18, 72)],
      interceptorSpawns: [
        { pos: V(-10, 24), yaw: Math.PI }, { pos: V(10, 24), yaw: Math.PI },
        { pos: V(36, 200), yaw: Math.PI }, { pos: V(44, 200), yaw: Math.PI },
      ],
      road,
      coverPoints: this.cover,
      gate,
      gateOpenVisual: gateOpen,
      roadblocks,
      destructibles: this.destructibles,
      searchlights,
      playerStart: { pos: V(6, 316), yaw: 0 },
      carStart: { pos: V(-3, 314), yaw: 0 },
      mainframe,
      mainframeGlow: glow,
      hostage: { pos: V(24, -44), yaw: Math.PI / 2 },
      extraction,
      courtyardEntry: V(0, 36),
      alarmLights,
      boomBarrier: boom,
    };
    void vaultDoor; void terraceDoor;
  }
}
