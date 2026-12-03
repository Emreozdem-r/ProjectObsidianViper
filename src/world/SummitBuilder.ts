import * as THREE from 'three';
import { LevelBuilder, TEX_SCALE, type CameraSpec, type GuardSpec, type Level } from './LevelBuilder';
import { Tex } from '../engine/Textures';
import { Zone, ZoneMap, ZoneType } from './Zones';
import { NavGraph } from './NavGraph';
import { Destructible } from './Destructible';

/** Fixed points of Operation III that the mission logic needs. */
export interface SummitInfo {
  observatory: THREE.Vector3;
  /** Where Vera parks the Spy-Car in the compound courtyard. */
  park: THREE.Vector3;
  dome: THREE.Object3D;
  /** Interceptors that join the chase from the extraction side once the agent is driving. */
  aheadSpawns: { pos: THREE.Vector3; yaw: number }[];
}

/** Getaway road, courtyard → gate → village bend → east ridge → extraction tunnel. */
const ROAD: [number, number][] = [
  [6, -14], [0, 4], [0, 24], [0, 64], [14, 92], [48, 104], [92, 96], [128, 64], [142, 20], [144, -40], [144, -100], [146, -140], [146, -172],
];

/**
 * Operation III – White Summit. A snowbound alpine plateau at dawn: the cable-car top station and a
 * small ski village (public), a restricted pine ridge, and the walled Aurora Observatory compound
 * with the Syndicate chairman inside. The getaway road loops east to a tunnel through the mountain.
 *
 * Coordinates: x east, z south. All walkable ground is the plateau at y = 0.
 */
export class SummitBuilder extends LevelBuilder {
  summit!: SummitInfo;

  buildSummit(): Level {
    const world = this.world;
    const std = (o: THREE.MeshStandardMaterialParameters, map: THREE.Texture | null = null) => {
      let m: THREE.Texture | null = null;
      if (map) { m = map.clone(); m.repeat.set(1, 1); m.needsUpdate = true; }
      return new THREE.MeshStandardMaterial({ map: m, roughness: 0.85, metalness: 0.02, ...o });
    };
    Object.assign(this.mats, {
      snowGround: std({ color: 0xf4f7fb, roughness: 0.92 }, Tex.snow()),
      snowCap: std({ color: 0xf6f8fc, roughness: 0.9 }, Tex.snow()),
      road: std({ color: 0x737c8a, roughness: 0.6, metalness: 0.1 }, Tex.asphalt()),
      cliff: std({ color: 0x5d6470, roughness: 1, flatShading: true }),
      peakSnow: std({ color: 0xeef2f8, roughness: 0.95, flatShading: true }),
      pine: std({ color: 0x1f3a2c, roughness: 1, flatShading: true }),
      pineSnow: std({ color: 0xe8eef6, roughness: 1, flatShading: true }),
      timber: std({ color: 0x5a3e2a, roughness: 0.9 }, Tex.wood()),
      timberDark: std({ color: 0x3a2a1e, roughness: 0.9 }, Tex.wood()),
      stucco: std({ color: 0xe6e0d4, roughness: 0.9 }, Tex.plaster()),
      bunker: std({ color: 0xbfc4ca, roughness: 0.85 }, Tex.concrete()),
      obsWall: std({ color: 0xe4e7eb, roughness: 0.6 }, Tex.concrete()),
      steelBlue: std({ color: 0x55606c, roughness: 0.45, metalness: 0.5 }),
      orange: std({ color: 0xe0622a, roughness: 0.6 }),
      redCabin: std({ color: 0xb02a24, roughness: 0.5, metalness: 0.2 }),
      glassCold: new THREE.MeshStandardMaterial({ color: 0x2a3a4e, roughness: 0.06, metalness: 0.5 }),
      warmWin: new THREE.MeshBasicMaterial({ color: 0xffc27a }),
      tunnelLamp: new THREE.MeshBasicMaterial({ color: 0xbfe8ff }),
      floorTile: std({ color: 0x8e949c, roughness: 0.5 }, Tex.tiles()),
      consoleMat: std({ color: 0x2a2e34, roughness: 0.5, metalness: 0.4 }),
    });
    Object.assign(TEX_SCALE, { snowGround: 6, snowCap: 4, road: 8, bunker: 4, obsWall: 4, timber: 1.5, timberDark: 1.5, stucco: 3, floorTile: 2 });

    const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
    const box = (k: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, solid = true) => {
      if (x0 > x1) [x0, x1] = [x1, x0];
      if (z0 > z1) [z0, z1] = [z1, z0];
      if (solid) this.solid(k, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
      else this.vbox(k, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
    };
    const invisible = (x0: number, x1: number, z0: number, z1: number, h = 6) =>
      world.add({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, minY: -3, maxY: h, blocksVision: false });
    /** Snow layer on a flat roof or wall top. */
    const cap = (x0: number, x1: number, z0: number, z1: number, y: number, t = 0.25) => box('snowCap', x0 - 0.15, x1 + 0.15, y, y + t, z0 - 0.15, z1 + 0.15, false);
    /** Pitched roof (ridge along x) with snow on both slopes. */
    const pitched = (x0: number, x1: number, z0: number, z1: number, y: number, k = 'timberDark') => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, half = (z1 - z0) / 2 + 0.6, rise = half * 0.55;
      const len = Math.hypot(half, rise), a = Math.atan2(rise, half);
      for (const s of [-1, 1]) {
        this.geo(k, new THREE.BoxGeometry(x1 - x0 + 1.2, 0.25, len), cx, y + rise / 2, cz + s * half / 2, s * a, 0, 0);
        this.geo('snowCap', new THREE.BoxGeometry(x1 - x0 + 1.1, 0.18, len * 0.96), cx, y + rise / 2 + 0.2, cz + s * half / 2, s * a, 0, 0);
      }
      // gable ends
      for (const x of [x0 - 0.02, x1 + 0.02]) {
        const sh = new THREE.Shape([new THREE.Vector2(-half + 0.6, 0), new THREE.Vector2(half - 0.6, 0), new THREE.Vector2(0, rise - 0.3)]);
        this.geo('timber', new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }), x, y, cz, 0, Math.PI / 2, 0);
      }
    };
    /** Rows of windows on the long (z) faces of a building block. */
    const windows = (x0: number, x1: number, z0: number, z1: number, h: number, k: string) => {
      for (let x = x0 + 1.6; x < x1 - 1; x += 2.8) for (let y = 1.3; y < h - 1; y += 2.9) {
        for (const z of [z0 - 0.03, z1 + 0.03]) this.vbox(k, x, y + 0.5, z, 1.1, 1.3, 0.05);
      }
    };

    const roadDist = (x: number, z: number): number => {
      let best = Infinity;
      for (let i = 0; i < ROAD.length - 1; i++) {
        const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1];
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return best;
    };
    // ===== ground: one snowfield, invisible rim, cliffs and peaks beyond
    this.vbox('snowGround', 0, -1.5, 10, 340, 3, 370);
    world.add({ cx: 0, cz: 10, hx: 170, hz: 185, minY: -3, maxY: 0, tag: 'ground' });
    invisible(-171, -166, -176, 196); invisible(166, 171, -176, 196); invisible(-171, 171, -176, -171); invisible(-171, 171, 191, 196);
    // rim rocks and the surrounding range
    for (let i = 0; i < 70; i++) {
      const t = i / 70 * Math.PI * 2;
      const rx = Math.cos(t) * 168, rz = 10 + Math.sin(t) * 183;
      const s = 6 + this.rnd() * 9;
      const cx = Math.max(-178, Math.min(178, rx)), cz = Math.max(-182, Math.min(200, rz));
      if (roadDist(cx, cz) < s * 1.6 + 7) continue;                    // keep the getaway road clear
      this.geo('cliff', new THREE.DodecahedronGeometry(1, 0), cx, s * 0.3, cz, this.rnd() * 3, this.rnd() * 3, 0, s * 1.6, s * 0.8, s * 1.4);
      world.add({ cx, cz, hx: s * 0.95, hz: s * 0.95, minY: -3, maxY: s * 0.9, blocksVision: true });   // solid core: no driving through the rocks
    }
    const peak = (x: number, z: number, r: number, h: number) => {
      this.geo('cliff', new THREE.ConeGeometry(r, h, 7, 1), x, h / 2 - 20, z, 0, this.rnd() * 3, 0);
      this.geo('peakSnow', new THREE.ConeGeometry(r * 0.42, h * 0.42, 7, 1), x, h - 20 - h * 0.21 + 0.5, z, 0, this.rnd() * 3, 0);
    };
    for (let i = 0; i < 22; i++) {
      const t = i / 22 * Math.PI * 2 + this.rnd() * 0.2;
      const d = 390 + this.rnd() * 240;
      peak(Math.cos(t) * d, Math.sin(t) * d, 80 + this.rnd() * 80, 170 + this.rnd() * 230);
    }
    // the east wall of rock – solid, so nothing drives into it
    for (let z = -175; z <= -40; z += 16) this.geo('cliff', new THREE.BoxGeometry(14, 30 + this.rnd() * 16, 17), 160, 12, z, 0, 0, (this.rnd() - 0.5) * 0.2);
    world.add({ cx: 160, cz: -105, hx: 7.6, hz: 73, minY: -3, maxY: 40, blocksVision: true });
    // the north wall of rock with the extraction tunnel: the road runs straight into it
    const TX0 = 141, TX1 = 151, TZ = -158, TH = 7.5;          // portal x range, face z, clear height
    box('cliff', 104, TX0, 0, 28, -176, TZ);
    box('cliff', TX1, 168, 0, 28, -176, TZ);
    box('cliff', TX0, TX1, TH, 28, -176, TZ);
    for (let i = 0; i < 9; i++) this.geo('cliff', new THREE.DodecahedronGeometry(1, 0), 108 + i * 7.5, 24 + this.rnd() * 6, -167 + this.rnd() * 4, this.rnd() * 3, this.rnd() * 3, 0, 9, 7 + this.rnd() * 5, 8);
    // concrete portal and lining
    box('bunker', TX0 - 1.4, TX1 + 1.4, TH, TH + 1.6, TZ - 0.3, TZ + 0.6);
    box('bunker', TX0 - 1.4, TX0, 0, TH, TZ - 0.3, TZ + 0.6);
    box('bunker', TX1, TX1 + 1.4, 0, TH, TZ - 0.3, TZ + 0.6);
    box('bunker', TX0, TX0 + 0.3, 0, TH, -176, TZ, false);
    box('bunker', TX1 - 0.3, TX1, 0, TH, -176, TZ, false);
    box('bunker', TX0, TX1, TH - 0.3, TH, -176, TZ, false);
    box('black', TX0, TX1, 0, TH, -175.6, -175.2, false);                  // the tunnel bends away into darkness
    for (let z = -160; z > -175; z -= 4.5) {
      this.vbox('tunnelLamp', 146, TH - 0.4, z, 1.6, 0.12, 0.4);
      this.vbox('tunnelLamp', TX0 + 0.35, 0.6, z, 0.06, 0.1, 1.2);                 // kerb reflectors
      this.vbox('tunnelLamp', TX1 - 0.35, 0.6, z, 0.06, 0.1, 1.2);
    }
    this.label('EXTRACTION', 146, TH + 3, TZ + 0.62, 0, 9, '#7ad6ff', 'rgba(6,12,20,0.9)');
    this.pointLight(146, 6, -162, 0x9fd8ff, 12, 22, 0, false);
    this.pointLight(146, 6, -171, 0x9fd8ff, 8, 18, 0, false);
    this.pointLight(146, 8, -150, 0x9fd8ff, 8, 22, 0, false);
    // signs along the east road pointing the way
    for (const z of [-40, -100]) {
      this.vbox('bunker', 150.5, 1.4, z, 0.15, 2.8, 0.15);
      this.label('EXTRACTION ↑', 150.5, 3.2, z + 0.1, 0, 4.2, '#7ad6ff', 'rgba(6,12,20,0.9)');
    }

    // ===== the road (packed snow) with orange marker poles
    for (let i = 0; i < ROAD.length - 1; i++) {
      const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      this.vbox('road', (ax + bx) / 2, 0.02, (az + bz) / 2, 9, 0.04, len, Math.atan2(dx, dz));
      this.geo('road', new THREE.CylinderGeometry(4.5, 4.5, 0.04, 16), bx, 0.021, bz);
      if (i < 2) continue; // no poles inside the compound
      const nx = -dz / len, nz = dx / len;
      for (let t = 6; t < len; t += 14) for (const s of [-1, 1]) {
        const x = ax + dx * t / len + nx * s * 5.6, z = az + dz * t / len + nz * s * 5.6;
        this.geo('steelBlue', new THREE.CylinderGeometry(0.04, 0.04, 1.6, 5), x, 0.8, z);
        this.geo('orange', new THREE.CylinderGeometry(0.05, 0.05, 0.35, 5), x, 1.55, z);
      }
    }

    // ===== cable-car top station (start, public)
    const SX0 = -48, SX1 = -24, SZ0 = 148, SZ1 = 172;
    this.wallZ('bunker', SX0, SZ0, SZ1, 0, 7, 0.4);
    this.wallZ('bunker', SX1, SZ0, SZ1, 0, 7, 0.4);
    this.wallX('bunker', SZ0, SX0, SX1, 0, 7, 0.4, [[-40, -32, 3.4]]);
    this.wallX('bunker', SZ1, SX0, SX1, 0, 7, 0.4, [[-39, -33, 6.2]]);           // the cable bay (gondola side)
    box('bunker', SX0 - 0.3, SX1 + 0.3, 7, 7.5, SZ0 - 0.3, SZ1 + 0.3);
    cap(SX0 - 0.3, SX1 + 0.3, SZ0 - 0.3, SZ1 + 0.3, 7.5, 0.35);
    invisible(-39, -33, SZ1 - 0.3, SZ1 + 1.5);                                   // don't walk off down the cable
    box('bunker', SX0 + 0.2, SX1 - 0.2, 0, 0.03, SZ0 + 0.2, SZ1 - 0.2, false);
    // gondola cabin parked in the bay, on its hanger and the haul rope
    const gx = -36, gz = 166;
    box('redCabin', gx - 1.6, gx + 1.6, 0.6, 3.0, gz - 1.3, gz + 1.3);
    box('glassCold', gx - 1.62, gx + 1.62, 1.6, 2.7, gz - 1.0, gz + 1.0, false);
    box('steelBlue', gx - 0.1, gx + 0.1, 3.0, 6.2, gz - 0.1, gz + 0.1, false);
    box('steelBlue', gx - 3, gx + 3, 6.2, 6.5, gz - 0.3, gz + 0.3, false);
    // haul ropes falling away south down the mountain
    for (const dx of [-0.6, 0.6]) this.geo('black', new THREE.CylinderGeometry(0.04, 0.04, 455, 4), gx + dx, 6.35 - 78, SZ1 + 214, Math.atan2(428, -156), 0, 0);
    this.label('AURORA LINE · TOP STATION 2870 m', -36, 5.2, SZ0 - 0.25, Math.PI, 10, '#e8f0ff', 'rgba(20,30,50,0.9)');
    this.pointLight(-36, 6.2, 158, 0xdfe8ff, 5, 16, 0, false);

    // ===== ski village (public): lodge, chalets, ski-lift tower
    const SVX0 = 14, SVX1 = 46, SVZ0 = 118, SVZ1 = 140;
    box('stucco', SVX0, SVX1, 0, 8, SVZ0, SVZ1);
    box('timber', SVX0 - 0.05, SVX1 + 0.05, 0, 1.2, SVZ0 - 0.05, SVZ1 + 0.05, false);
    windows(SVX0, SVX1, SVZ0, SVZ1, 8, 'warmWin');
    pitched(SVX0, SVX1, SVZ0, SVZ1, 8);
    this.label('LODGE AURORE', 30, 5.2, SVZ0 - 0.3, Math.PI, 9, '#3a2a1e', 'rgba(240,232,214,0.95)');
    const chalet = (x: number, z: number, w: number, d: number, h: number) => {
      box('timber', x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2);
      windows(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, 'warmWin');
      pitched(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h);
    };
    chalet(-12, 128, 9, 8, 4.5); chalet(-14, 112, 8, 7, 4); chalet(62, 128, 10, 8, 4.5); chalet(78, 142, 8, 8, 4.2);
    chalet(-62, 128, 9, 8, 4.4); chalet(-80, 150, 10, 9, 5);
    for (const [x, z] of [[-8, 102], [20, 104], [56, 112], [-28, 140]] as const) this.lamppost(x, z, 0xffc27a);
    // ski-lift towers marching up the slope to the north-west (scenery)
    for (let i = 0; i < 5; i++) {
      const x = -110 + i * 9, z = 140 - i * 22;
      this.solid('steelBlue', x, 5, z, 0.6, 10, 0.6);
      this.vbox('steelBlue', x, 10, z, 4, 0.3, 0.4);
    }
    // the sign where the restricted ridge begins
    for (const x of [-4, 3]) this.solid('steelBlue', x, 1.2, 88, 0.12, 2.4, 0.12);
    this.label('RESTRICTED · AURORA FOUNDATION · NO ENTRY', -0.5, 1.9, 87.9, Math.PI, 7, '#c8392f', 'rgba(244,241,232,0.95)');
    this.label('RESTRICTED · AURORA FOUNDATION · NO ENTRY', -0.5, 1.9, 88.1, 0, 7, '#c8392f', 'rgba(244,241,232,0.95)');

    // ===== Aurora Observatory compound (trespass) – walls, gate, buildings
    const CX0 = -60, CX1 = 60, CZ0 = -130, CZ1 = 20;
    this.wallX('bunker', CZ1, CX0, CX1, 0, 3.4, 0.6, [[-5, 5, 3.4]]);
    this.wallX('bunker', CZ0, CX0, CX1, 0, 3.4, 0.6);
    this.wallZ('bunker', CX0, CZ0, CZ1, 0, 3.4, 0.6, [[-101, -97, 3.4]]);       // collapsed breach on the west side
    this.wallZ('bunker', CX1, CZ0, CZ1, 0, 3.4, 0.6);
    cap(CX0, CX1, CZ1 - 0.3, CZ1 + 0.3, 3.4, 0.2); cap(CX0, CX1, CZ0 - 0.3, CZ0 + 0.3, 3.4, 0.2);
    cap(CX0 - 0.3, CX0 + 0.3, CZ0, CZ1, 3.4, 0.2); cap(CX1 - 0.3, CX1 + 0.3, CZ0, CZ1, 3.4, 0.2);
    for (const [x, z, s] of [[-64, -103, 1.2], [-62.8, -95.2, 0.7]] as const) this.rock(x, z, s);
    // gate posts, raised barrier, booth
    for (const x of [-5.6, 5.6]) this.solid('steelBlue', x, 2.2, CZ1, 0.8, 4.4, 0.8);
    const barrier = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 9, 0.15), this.mats.orange); arm.position.y = 4.5; barrier.add(arm);
    barrier.position.set(-5.2, 1.1, CZ1 + 0.6); barrier.rotation.z = -0.15;
    this.scene.add(barrier);
    box('bunker', 8, 12, 0, 2.8, 22, 26); cap(8, 12, 22, 26, 2.8);
    box('glassCold', 7.95, 12.05, 1.3, 2.2, 21.95, 26.05, false);
    this.label('AURORA OBSERVATORY', -16, 2.0, CZ1 + 0.32, 0, 8, '#e8f0ff', 'rgba(20,30,50,0.9)');
    this.lamppost(-8, 28, 0xdfe8ff); this.lamppost(8, 14, 0xdfe8ff);
    // barracks (west) and motor pool (east, open to the courtyard)
    box('bunker', -52, -30, 0, 4.2, -30, -6); cap(-52, -30, -30, -6, 4.2);
    windows(-52, -30, -30, -6, 4.2, 'glassCold');
    box('steelBlue', -41.8, -40.2, 0, 2.4, -6.05, -5.9, false);
    this.wallX('bunker', -38, 28, 56, 0, 5, 0.4);
    this.wallX('bunker', -6, 28, 56, 0, 5, 0.4);
    this.wallZ('bunker', 56, -38, -6, 0, 5, 0.4);
    box('steelBlue', 27.6, 56.2, 5, 5.4, -38.2, -5.8); cap(27.6, 56.2, -38.2, -5.8, 5.4, 0.3);
    this.label('MOTOR POOL', 27.4, 4.2, -22, -Math.PI / 2, 6, '#1a1a1a', 'rgba(240,178,28,0.95)');
    this.pointLight(42, 4.6, -22, 0xdfe8ff, 6, 18, 6, true);
    // watchtower over the gate approach (sniper)
    for (const [x, z] of [[-50, 8], [-46, 8], [-50, 12], [-46, 12]] as const) this.solid('timberDark', x, 3.9, z, 0.3, 7.8, 0.3);
    box('timber', -50.6, -45.4, 7.8, 8.1, 7.4, 12.6); cap(-50.6, -45.4, 7.4, 12.6, 8.1, 0.12);
    box('timberDark', -50.6, -45.4, 10.6, 10.9, 7.4, 12.6, false); cap(-50.6, -45.4, 7.4, 12.6, 10.9, 0.2);
    // radar dish behind the observatory
    this.solid('steelBlue', -36, 2.5, -112, 1.2, 5, 1.2);
    this.geo('obsWall', new THREE.CylinderGeometry(5, 4.6, 0.5, 20), -36, 7, -112, 0.9, 0.6, 0);
    this.geo('steelBlue', new THREE.CylinderGeometry(0.1, 0.1, 4, 6), -35, 8, -110.5, 0.9, 0.6, 0);
    // cover: crates, fuel drums, snowed-under pallets; dumpsters for bodies
    for (const [x, z, s, y] of [[-20, -20, 1.6, 0.2], [-18.2, -21, 1.2, 0.5], [22, 6, 1.6, 0], [18, -48, 1.6, 0.3], [-24, -54, 1.6, 0], [-22.4, -55.4, 1.1, 0.6], [30, -60, 1.6, 0], [-44, -66, 1.6, 0]] as const) this.crate(x, z, s, y);
    for (const [x, z] of [[-34, -2], [-32.6, -2.2], [-33.4, -0.8], [48, -45], [49.3, -44.6]] as const) {
      this.geo('orange', new THREE.CylinderGeometry(0.4, 0.4, 1.2, 10), x, 0.6, z);
      world.add({ cx: x, cz: z, hx: 0.4, hz: 0.4, minY: 0, maxY: 1.2 });
    }
    this.dumpster(-28, 12, 0); this.dumpster(-54, -86, Math.PI / 2); this.dumpster(52, -110, Math.PI / 2);

    // ===== the observatory drum (hostile): 20-sided wall, south door, low west crawl vent, dome
    const O = V(0, -88), R = 15, NSEG = 20, WALL_H = 9;
    for (let i = 0; i < NSEG; i++) {
      const a0 = (i / NSEG) * Math.PI * 2, a1 = ((i + 1) / NSEG) * Math.PI * 2, am = (a0 + a1) / 2;
      const x = O.x + Math.sin(am) * R, z = O.z + Math.cos(am) * R;
      const chord = 2 * R * Math.sin(Math.PI / NSEG) + 0.12;
      const yaw = am;                               // local x runs along the tangent
      const door = i === 0;                         // facing +z (south)
      const vent = i === 14;                        // facing −x (west)
      if (door) {
        this.solid('obsWall', x, (3.2 + WALL_H) / 2, z, chord, WALL_H - 3.2, 0.7, yaw);
      } else if (vent) {
        this.solid('obsWall', x, (1.1 + WALL_H) / 2, z, chord, WALL_H - 1.1, 0.7, yaw);
        this.vbox('steelBlue', x, 0.55, z, chord * 0.9, 0.08, 0.75, yaw);   // grille frame lip
      } else this.solid('obsWall', x, WALL_H / 2, z, chord, WALL_H, 0.7, yaw);
    }
    this.geo('floorTile', new THREE.CylinderGeometry(R - 0.3, R - 0.3, 0.05, 28), O.x, 0.03, O.z);
    this.geo('steelBlue', new THREE.TorusGeometry(R + 0.05, 0.25, 6, 40), O.x, WALL_H, O.z, Math.PI / 2, 0, 0);
    this.label('STAFF ONLY', 2.35, 4.0, O.z + R + 0.3, 0.157, 3.2, '#e8f0ff', 'rgba(150,20,20,0.9)');
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xc9d0d8, metalness: 0.75, roughness: 0.28, side: THREE.DoubleSide });
    const dome = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(R + 0.4, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    shell.castShadow = true; dome.add(shell);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(3, 0.4, R * 1.1), new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.6, side: THREE.DoubleSide }));
    slit.position.set(0, R * 0.55, -R * 0.45); slit.rotation.x = 0.85; dome.add(slit);
    const snowDome = new THREE.Mesh(new THREE.SphereGeometry(R + 0.5, 32, 6, 0, Math.PI * 2, 0, Math.PI * 0.16), this.mats.snowCap);
    dome.add(snowDome);
    dome.position.set(O.x, WALL_H, O.z);
    this.scene.add(dome);
    // inside: telescope on its pier, console ring, server racks
    this.solid('bunker', O.x, 1.6, O.z - 3, 3.2, 3.2, 3.2);
    this.geo('obsWall', new THREE.CylinderGeometry(1.15, 1.4, 10, 18), O.x, 6.2, O.z - 5.4, -0.75, 0, 0);
    this.geo('black', new THREE.CylinderGeometry(1.2, 1.2, 0.4, 18), O.x, 9.8, O.z - 8.9, -0.75, 0, 0);
    for (const [dx, dz, yaw] of [[-6, 5, 0.5], [0, 7, 0], [6, 5, -0.5]] as const) {
      this.solid('consoleMat', O.x + dx, 0.5, O.z + dz, 3.2, 1.0, 1.0, yaw);
      for (const sx of [-0.7, 0.7]) {
        const cx = O.x + dx + Math.cos(yaw) * sx + Math.sin(yaw) * 0.25, cz = O.z + dz - Math.sin(yaw) * sx + Math.cos(yaw) * 0.25;
        this.vbox('black', cx, 1.32, cz, 1.12, 0.66, 0.06, yaw);
        this.vbox('screen', cx - Math.sin(yaw) * 0.04, 1.32, cz - Math.cos(yaw) * 0.04, 1.0, 0.56, 0.02, yaw);
      }
    }
    for (const [dx, dz] of [[-10.5, -6], [10.5, -6], [-11.5, -1], [11.5, -1]] as const) this.solid('server', O.x + dx, 1.1, O.z + dz, 1.4, 2.2, 0.9, dx < 0 ? Math.PI / 2 : -Math.PI / 2);
    this.closet(O.x + 9, O.z + 8.6, -Math.PI * 0.75);
    this.pointLight(O.x - 5, 6, O.z + 2, 0x9fc6ff, 6, 18, 9, true);
    this.pointLight(O.x + 5, 6, O.z - 6, 0x9fc6ff, 6, 18, 9, true);
    this.cover.push(V(-6, -80), V(6, -80), V(0, -78), V(-9, -88), V(9, -88));

    // ===== pine forest on the restricted ridge (kept off the road, the compound and the buildings)
    const pine = (x: number, z: number, s: number) => {
      this.geo('timberDark', new THREE.CylinderGeometry(0.14 * s, 0.24 * s, 1.6 * s, 6), x, 0.8 * s, z);
      for (let i = 0; i < 4; i++) {
        const r = (1.9 - i * 0.42) * s, y = (1.6 + i * 1.15) * s;
        this.geo('pine', new THREE.ConeGeometry(r, 2.1 * s, 8), x, y, z, 0, i * 0.7, 0);
        this.geo('pineSnow', new THREE.ConeGeometry(r * 0.82, 0.9 * s, 8), x, y + 0.55 * s, z, 0, i * 0.7 + 0.3, 0);
      }
      world.add({ cx: x, cz: z, hx: 0.3 * s, hz: 0.3 * s, minY: 0, maxY: 6 * s, blocksVision: false });
    };
    const inBox = (x: number, z: number, x0: number, x1: number, z0: number, z1: number, m: number) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
    let planted = 0;
    for (let tries = 0; tries < 2400 && planted < 330; tries++) {
      const x = -158 + this.rnd() * 316, z = -165 + this.rnd() * 350;
      if (roadDist(x, z) < 9) continue;
      if (inBox(x, z, CX0, CX1, CZ0, CZ1, 6)) continue;
      if (inBox(x, z, SX0, SX1, SZ0, SZ1, 6) || inBox(x, z, SVX0, SVX1, SVZ0, SVZ1, 6)) continue;
      if (x > 136 && z < -120) continue;
      if (z > 95 && this.rnd() < 0.6) continue;     // thinner in the village
      pine(x, z, 0.9 + this.rnd() * 0.9);
      planted++;
    }
    for (let i = 0; i < 40; i++) {
      const x = -150 + this.rnd() * 300, z = -150 + this.rnd() * 300;
      if (roadDist(x, z) < 8 || inBox(x, z, CX0, CX1, CZ0, CZ1, 4)) continue;
      this.rock(x, z, 0.6 + this.rnd() * 1.2);
    }

    // ===== zones (first match wins)
    const zones: Zone[] = [
      { name: 'Observatory', type: ZoneType.HOSTILE, x0: -13.5, x1: 13.5, z0: -95, z1: -81, y0: -1, y1: 12, indoors: true },
      { name: 'Observatory', type: ZoneType.HOSTILE, x0: -7, x1: 7, z0: -102.5, z1: -73.5, y0: -1, y1: 12, indoors: true },
      { name: 'Top Station', type: ZoneType.PUBLIC, x0: SX0, x1: SX1, z0: SZ0, z1: SZ1, y0: -1, y1: 7, indoors: true },
      { name: 'Aurora Compound', type: ZoneType.TRESPASS, x0: CX0, x1: CX1, z0: CZ0, z1: CZ1, y0: -1, y1: 40, indoors: false },
      { name: 'Ski Village', type: ZoneType.PUBLIC, x0: -170, x1: 170, z0: 89, z1: 196, y0: -1, y1: 40, indoors: false },
      { name: 'Restricted Ridge', type: ZoneType.TRESPASS, x0: -170, x1: 170, z0: -176, z1: 89, y0: -1, y1: 40, indoors: false },
    ];

    this.batch.flush(this.scene);

    // ===== navigation graph
    const nav = new NavGraph();
    const fits = (x: number, y: number, z: number) => {
      const g = world.groundHeight(x, z, y + 0.6, 0.3);
      if (Math.abs(g - y) > 0.15) return false;
      return !world.overlapsCircle(x, z, 0.5, y + 0.4, y + 1.7);
    };
    for (let x = -104; x <= 152; x += 3.5) for (let z = -146; z <= 172; z += 3.5) if (fits(x, 0, z)) nav.addNode(V(x, z));
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) for (const r of [6, 11]) if (fits(O.x + Math.sin(a) * r, 0, O.z + Math.cos(a) * r)) nav.addNode(V(O.x + Math.sin(a) * r, O.z + Math.cos(a) * r));
    for (const p of [V(2.3, -70.5), V(2.3, -73.2), V(2, -76)]) nav.addNode(p);
    for (const p of this.doorNodes) if (fits(p.x, p.y, p.z)) nav.addNode(p);
    nav.autoLink(world, 5.2);

    // ===== people
    const guards: GuardSpec[] = [
      { name: 'Corvin Hale', role: 'boss', type: 'officer', enforcer: false, pos: V(-2, -84), yaw: 0, patrol: [V(-2, -84), V(4, -86), V(3, -84)] },
      { name: 'Bodyguard Strand', role: 'bodyguard', type: 'guard', enforcer: false, pos: V(4.5, -80), yaw: Math.PI * 0.85, patrol: [] },
      { name: 'Bodyguard Ivo', role: 'bodyguard', type: 'guard', enforcer: false, pos: V(-7, -90), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Dome Enforcer', role: 'rifleman', type: 'guard', enforcer: true, pos: V(8, -92), yaw: 0, patrol: [V(8, -92), V(-8, -94), V(-9, -82), V(8, -82)] },
      { name: 'Door Guard', role: 'heavy', type: 'guard', enforcer: false, pos: V(5.2, -71), yaw: Math.PI, patrol: [] },
      { name: 'Station Chief', role: 'officer', type: 'officer', enforcer: false, pos: V(-10, -40), yaw: 0, patrol: [V(-10, -40), V(14, -40), V(14, -64), V(-10, -64)] },
      { name: 'Courtyard Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-20, 4), yaw: Math.PI / 2, patrol: [V(-20, 4), V(20, 4), V(20, -10), V(-20, -10)] },
      { name: 'Motor Pool Guard', role: 'smg', type: 'guard', enforcer: false, pos: V(34, -14), yaw: Math.PI / 2, patrol: [V(34, -14), V(34, -32)] },
      { name: 'Barracks Guard', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-42, -2), yaw: Math.PI, patrol: [V(-42, -2), V(-26, -2)] },
      { name: 'Dish Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-40, -100), yaw: 0, patrol: [V(-40, -100), V(-40, -122), V(40, -122), V(40, -100)] },
      { name: 'Gate Guard', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-4, 25.5), yaw: Math.PI, patrol: [] },
      { name: 'Gate Heavy', role: 'heavy', type: 'guard', enforcer: false, pos: V(5, 26), yaw: Math.PI, patrol: [] },
      { name: 'Tower Marksman', role: 'sniper', type: 'guard', enforcer: false, pos: V(-48, 10, 8.1), yaw: Math.PI * 0.95, patrol: [] },
      { name: 'Ridge Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-30, 72), yaw: -Math.PI / 2, patrol: [V(-30, 72), V(30, 72), V(30, 50), V(-30, 50)] },
      { name: 'West Ridge Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-78, 40), yaw: 0, patrol: [V(-78, 40), V(-78, -60), V(-70, -110), V(-78, 40)] },
      { name: 'East Ridge Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(82, 40), yaw: 0, patrol: [V(82, 40), V(82, -70), V(70, -120), V(82, 40)] },
    ];
    const cameras: CameraSpec[] = [
      { pos: V(6.2, 20.9, 4.3), yaw: Math.PI, sweep: 0.75, pitch: -0.3 },
      { pos: V(-5, -73.1, 4.2), yaw: Math.PI * 0.9, sweep: 0.7, pitch: -0.35 },
    ];

    this.summit = {
      observatory: O.clone(),
      park: V(ROAD[0][0], ROAD[0][1]),
      dome,
      aheadSpawns: [{ pos: V(128, 64), yaw: Math.atan2(36, -32) }, { pos: V(140, 34), yaw: Math.atan2(12, -28) }],
    };
    const dummyGate = new Destructible('gate', new THREE.Group(), [], 1, 0, false);
    const far = V(0, 0, -999);
    return {
      zones: new ZoneMap(zones),
      lights: this.lights,
      containers: this.containers,
      doors: this.doors,
      nav,
      guards,
      cameras,
      turrets: [V(60, 112), V(154, -24)],
      interceptorSpawns: [{ pos: V(40, -17), yaw: Math.PI / 2 }, { pos: V(40, -28), yaw: Math.PI / 2 }],
      road: ROAD.map(([x, z]) => V(x, z)),
      coverPoints: this.cover,
      gate: dummyGate,
      gateOpenVisual: new THREE.Group(),
      roadblocks: [],
      destructibles: this.destructibles,
      searchlights: [],
      playerStart: { pos: V(-36, 156), yaw: 0 },
      carStart: { pos: V(146, -168), yaw: Math.PI },
      mainframe: far.clone().setY(-500),
      mainframeGlow: [],
      hostage: { pos: far.clone().setY(-500), yaw: 0 },
      extraction: V(146, -164),
      courtyardEntry: V(0, 20),
      alarmLights: [],
      boomBarrier: barrier,
      daylight: true,
      snow: true,
    };
  }
}
