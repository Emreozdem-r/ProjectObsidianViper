import * as THREE from 'three';
import { LevelBuilder, TEX_SCALE, type GuardSpec, type Level, type RunnerPoint } from './LevelBuilder';
import { Tex } from '../engine/Textures';
import { Zone, ZoneMap, ZoneType } from './Zones';
import { NavGraph } from './NavGraph';
import { Destructible } from './Destructible';

/** Sea surface height for the harbour (the ocean plane is moved here in day mode). */
export const HARBOUR_SEA_Y = -1.5;

/**
 * Operation II – Coral Harbour. A sun-bleached Mediterranean port at 14:10:
 * harbour plaza with a café and market, a row of flat-roofed houses, a construction site
 * with a two-storey concrete frame and a tower crane, and a pier with the getaway speedboat.
 *
 * Coordinates: x east, z south. The sea lies north of z = −45 (town) / z = −75 (site).
 */
export class HarbourBuilder extends LevelBuilder {
  buildHarbour(): Level {
    const world = this.world;
    const std = (o: THREE.MeshStandardMaterialParameters, map: THREE.Texture | null = null) => {
      let m: THREE.Texture | null = null;
      if (map) { m = map.clone(); m.repeat.set(1, 1); m.needsUpdate = true; }
      return new THREE.MeshStandardMaterial({ map: m, roughness: 0.85, metalness: 0.02, ...o });
    };
    Object.assign(this.mats, {
      paving: std({ color: 0xf0e2c4, roughness: 0.82 }, Tex.concrete()),
      quayStone: std({ color: 0xcfc2a6, roughness: 0.9 }, Tex.concrete()),
      street: std({ color: 0xd6d0c4, roughness: 0.9 }, Tex.concrete()),
      siteDirt: std({ color: 0xc9b48c, roughness: 1 }, Tex.concrete()),
      raw: std({ color: 0xcac6bc, roughness: 0.88 }, Tex.concrete()),
      houseA: std({ color: 0xf6efe2 }), houseB: std({ color: 0xead2ae }), houseC: std({ color: 0xd7e3e8 }),
      houseD: std({ color: 0xf0d6c4 }), houseE: std({ color: 0xe9e2bf }),
      roofTile: std({ color: 0xb5562f, roughness: 0.7 }),
      shutterBlue: std({ color: 0x2f6f9f, roughness: 0.6 }), shutterGreen: std({ color: 0x3f7f5a, roughness: 0.6 }),
      glassDay: new THREE.MeshStandardMaterial({ color: 0x24323e, roughness: 0.08, metalness: 0.35 }),
      craneYellow: std({ color: 0xf0b21c, roughness: 0.55, metalness: 0.25 }),
      steel: std({ color: 0x8d949b, roughness: 0.5, metalness: 0.45 }),
      plank: std({ color: 0xa47a4c, roughness: 0.9 }, Tex.wood()),
      awningRed: std({ color: 0xc8392f, roughness: 0.9, side: THREE.DoubleSide }),
      awningWhite: std({ color: 0xf4f1e8, roughness: 0.9, side: THREE.DoubleSide }),
      awningBlue: std({ color: 0x2d62ab, roughness: 0.9, side: THREE.DoubleSide }),
      palmTrunk: std({ color: 0x8a6a48, roughness: 1 }),
      palmLeaf: std({ color: 0x4a8a3a, roughness: 0.9, side: THREE.DoubleSide }),
      hullWhite: std({ color: 0xf6f6f2, roughness: 0.35 }),
      hullBlue: std({ color: 0x1f4f8f, roughness: 0.4 }),
      contBlue: std({ color: 0x2f6e8f, roughness: 0.7, metalness: 0.2 }), contRed: std({ color: 0xb3472f, roughness: 0.7, metalness: 0.2 }),
      contGreen: std({ color: 0x4f7f3a, roughness: 0.7, metalness: 0.2 }),
      hill: std({ color: 0x9a8a5a, roughness: 1, flatShading: true }),
      shrub: std({ color: 0x5a7a3a, roughness: 1, flatShading: true }),
      tarp: std({ color: 0x2f7fbf, roughness: 0.9 }),
    });
    Object.assign(TEX_SCALE, { paving: 4, quayStone: 5, street: 8, siteDirt: 9, raw: 4, plank: 1.5 });

    const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
    const box = (k: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, solid = true) => {
      if (solid) this.solid(k, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
      else this.vbox(k, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
    };
    /** Straight staircase of solid steps. `dir` 0:+x 1:−x 2:+z 3:−z; (x, z) is the bottom edge centre. */
    const stairs = (k: string, x: number, z: number, dir: 0 | 1 | 2 | 3, width: number, y0: number, steps: number, rise: number, run: number) => {
      for (let i = 0; i < steps; i++) {
        const a = i * run, b = (i + 1) * run, top = y0 + (i + 1) * rise;
        const along = dir === 0 ? [x + a, x + b] : dir === 1 ? [x - b, x - a] : dir === 2 ? [z + a, z + b] : [z - b, z - a];
        if (dir < 2) box(k, along[0], along[1], y0, top, z - width / 2, z + width / 2);
        else box(k, x - width / 2, x + width / 2, y0, top, along[0], along[1]);
      }
    };
    const invisible = (x0: number, x1: number, z0: number, z1: number, h = 4) =>
      world.add({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, minY: -3, maxY: h, blocksVision: false });

    // ===== ground: town quay (x −80..60, z −45..60) and reclaimed site land (x −140..−80, z −75..60)
    const ground = (k: string, x0: number, x1: number, z0: number, z1: number) => {
      this.vbox(k, (x0 + x1) / 2, -1.5, (z0 + z1) / 2, x1 - x0, 3, z1 - z0);
      world.add({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, minY: -3, maxY: 0, tag: 'ground' });
    };
    ground('paving', -80, 60, -45, -2);       // plaza + quay
    ground('street', -12, 12, -2, 62);        // street south from the plaza
    ground('paving', -80, -12, -2, 62);
    ground('paving', 12, 60, -2, 62);
    ground('siteDirt', -140, -80, -75, 62);
    // quay edge kerb + bollards
    this.vbox('quayStone', -10, 0.1, -44.8, 140, 0.2, 0.5);
    for (let x = -76; x <= 56; x += 8) if (Math.abs(x + 60) > 4) this.geo('steel', new THREE.CylinderGeometry(0.16, 0.2, 0.55, 8), x, 0.27, -44.4);
    // the sea may not be entered: invisible kerbs along the water (gap for the pier)
    invisible(-80, -63.2, -46, -45.2); invisible(-56.8, 60, -46, -45.2);
    invisible(-140, -80, -76, -75.2); invisible(-80.2, -79.4, -76, -45);
    invisible(-141, -140, -76, 62); invisible(60, 61, -46, 62); invisible(-141, 61, 62, 63);

    // ===== pier + speedboat (extraction)
    box('plank', -63, -57, -0.35, 0, -82, -45);
    for (let z = -80; z <= -47; z += 5) for (const x of [-62.6, -57.4]) this.geo('plank', new THREE.CylinderGeometry(0.18, 0.18, 2.4, 8), x, -1.2, z);
    invisible(-63.4, -63, -82.4, -45); invisible(-57, -56.6, -82.4, -45); invisible(-63.4, -56.6, -82.8, -82.3);
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.1, 8.6), this.mats.hullWhite); hull.position.y = 0.2; boat.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.6, 4, 1), this.mats.hullWhite); bow.rotation.set(-Math.PI / 2, Math.PI / 4, 0); bow.scale.set(1, 1, 0.55); bow.position.set(0, 0.2, -5.5); boat.add(bow);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.16, 8.5), this.mats.hullBlue); stripe.position.y = 0.35; boat.add(stripe);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 7.8), this.mats.plank); deck.position.y = 0.78; boat.add(deck);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.6, 0.06), this.mats.glassDay); screen.position.set(0, 1.15, -1.2); screen.rotation.x = -0.4; boat.add(screen);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 1.0), this.mats.awningWhite); seat.position.set(0, 1.05, 1.6); boat.add(seat);
    const motor = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.7), this.mats.black); motor.position.set(0, 0.6, 4.5); boat.add(motor);
    boat.position.set(-54.4, HARBOUR_SEA_Y + 0.55, -72);
    this.scene.add(boat);
    this.label('EXTRACTION', -57.6, 2.6, -68, -Math.PI / 2, 4, '#7ad6ff');

    // ===== harbour plaza: café, market stalls, palms
    const umbrella = (x: number, z: number, k: string) => {
      this.geo('steel', new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), x, 1.15, z);
      this.geo(k, new THREE.ConeGeometry(1.5, 0.55, 8, 1, true), x, 2.4, z);
    };
    const table = (x: number, z: number) => {
      this.solid('awningWhite', x, 0.37, z, 0.8, 0.74, 0.8);
      for (const [dx, dz] of [[0.8, 0], [-0.8, 0], [0, 0.8]]) this.solid('plank', x + dx, 0.23, z + dz, 0.45, 0.46, 0.45);
    };
    for (const [x, z, k] of [[-5.2, -24, 'awningRed'], [-10, -28, 'awningWhite'], [-1, -19, 'awningBlue'], [-11, -20, 'awningRed'], [0, -30, 'awningWhite']] as const) {
      table(x, z); umbrella(x, z, k);
    }
    box('houseA', -16, -2, 0, 3.2, -36.4, -35.8, false);        // café back wall + sign
    this.label('CAFÉ MARINA', -9, 3.6, -35.7, 0, 6, '#2d62ab', 'rgba(244,241,232,0.95)');
    const stall = (x: number, z: number, a: string, b: string) => {
      this.solid('plank', x, 0.5, z, 3, 1, 1.4);
      for (const [dx, dz] of [[-1.4, -0.65], [1.4, -0.65], [-1.4, 0.65], [1.4, 0.65]]) this.vbox('steel', x + dx, 1.25, z + dz, 0.07, 2.5, 0.07);
      this.vbox(a, x - 0.75, 2.55, z, 1.5, 0.06, 1.8); this.vbox(b, x + 0.75, 2.55, z, 1.5, 0.06, 1.8);
      for (let i = 0; i < 6; i++) this.vbox(i % 2 ? 'houseB' : 'shrub', x - 1.1 + i * 0.44, 1.12, z, 0.36, 0.24, 0.9);
    };
    stall(14, -32, 'awningRed', 'awningWhite'); stall(14, -24, 'awningBlue', 'awningWhite'); stall(14, -16, 'awningRed', 'awningWhite'); stall(14, -8, 'awningBlue', 'awningWhite');
    const palm = (x: number, z: number, h: number) => {
      const lean = (this.rnd() - 0.5) * 0.25;
      this.geo('palmTrunk', new THREE.CylinderGeometry(0.16, 0.26, h, 7), x, h / 2, z, lean, 0, lean * 0.5);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + this.rnd();
        this.geo('palmLeaf', new THREE.BoxGeometry(0.55, 0.03, 2.6), x + Math.sin(a) * 1.1, h + 0.05, z + Math.cos(a) * 1.1, 0.45, a, 0);
      }
      world.add({ cx: x, cz: z, hx: 0.25, hz: 0.25, minY: 0, maxY: h, blocksVision: false });
    };
    for (const [x, z] of [[-20, -38], [20, -38], [-20, -4], [20, -4], [8, 6], [-8, 6], [8, 30], [-8, 30], [40, -42], [-40, -42]]) palm(x, z, 6 + this.rnd() * 2.5);
    // fountain-less plaza centrepiece: a stone obelisk sundial
    this.solid('quayStone', 2, 0.4, -12, 3, 0.8, 3);
    this.solid('quayStone', 2, 2.6, -12, 0.7, 3.6, 0.7);

    // ===== old town blocks (scenery + sight-blockers)
    const house = (k: string, x0: number, x1: number, z0: number, z1: number, h: number, roof = true) => {
      if (x0 > x1) [x0, x1] = [x1, x0];
      if (z0 > z1) [z0, z1] = [z1, z0];
      box(k, x0, x1, 0, h, z0, z1);
      // windows + shutters on the two long faces
      const wk = this.rnd() < 0.5 ? 'shutterBlue' : 'shutterGreen';
      for (let x = x0 + 1.6; x < x1 - 1; x += 2.6) for (let y = 1.6; y < h - 1; y += 2.8) {
        for (const z of [z0 - 0.03, z1 + 0.03]) { this.vbox('glassDay', x, y + 0.4, z, 0.9, 1.2, 0.04); this.vbox(wk, x - 0.62, y + 0.4, z, 0.34, 1.3, 0.06); this.vbox(wk, x + 0.62, y + 0.4, z, 0.34, 1.3, 0.06); }
      }
      for (let z = z0 + 1.6; z < z1 - 1; z += 2.6) for (let y = 1.6; y < h - 1; y += 2.8) {
        for (const x of [x0 - 0.03, x1 + 0.03]) { this.vbox('glassDay', x, y + 0.4, z, 0.04, 1.2, 0.9); this.vbox(wk, x, y + 0.4, z - 0.62, 0.06, 1.3, 0.34); this.vbox(wk, x, y + 0.4, z + 0.62, 0.06, 1.3, 0.34); }
      }
      // door + base band
      this.vbox('roofTile', (x0 + x1) / 2, 0.25, (z0 + z1) / 2, x1 - x0 + 0.06, 0.5, z1 - z0 + 0.06);
      if (roof) { this.vbox('roofTile', (x0 + x1) / 2, h + 0.06, (z0 + z1) / 2, x1 - x0 + 0.4, 0.12, z1 - z0 + 0.4); }
    };
    const hk = ['houseA', 'houseB', 'houseC', 'houseD', 'houseE'];
    house('houseB', -26, -14, 3, 14, 9); house('houseA', -40, -27, 3, 14, 7); house('houseC', -26, -14, 17, 32, 8); house('houseD', -42, -27, 17, 34, 10);
    house('houseE', 14, 26, 3, 14, 8); house('houseC', 28, 42, 3, 18, 11); house('houseA', 14, 26, 18, 32, 7); house('houseB', 30, 46, 22, 36, 9);
    house('houseD', -26, -14, 40, 52, 6.5); house('houseA', 14, 28, 40, 54, 8);
    house('houseE', 27, 46, -38, -8, 12);                        // harbour office
    this.label('HARBOUR MASTER', 36.5, 10.4, -38.1, Math.PI, 9, '#2d62ab', 'rgba(244,241,232,0.95)');
    house('houseC', 48, 58, -38, -20, 8); house('houseA', 48, 58, -14, 0, 9.5);
    house('houseB', -78, -44, 6, 20, 7.5); house('houseD', -78, -60, 26, 44, 9);
    // distant hills behind the town
    for (let i = 0; i < 14; i++) {
      const x = -180 + i * 28 + this.rnd() * 10, z = 110 + this.rnd() * 40, s = 22 + this.rnd() * 26;
      this.geo('hill', new THREE.DodecahedronGeometry(1, 1), x, -s * 0.25, z, 0, this.rnd() * 3, 0, s * 1.6, s * 0.75, s);
    }
    for (let i = 0; i < 60; i++) this.geo('shrub', new THREE.IcosahedronGeometry(1, 0), -170 + this.rnd() * 330, 2 + this.rnd() * 6, 92 + this.rnd() * 30, 0, this.rnd() * 3, 0, 1.5 + this.rnd() * 2, 1 + this.rnd(), 1.5 + this.rnd() * 2);
    // moored fishing boats + breakwater with a little light
    for (const [x, k] of [[-30, 'hullBlue'], [-12, 'hullWhite'], [6, 'hullWhite'], [22, 'contRed'], [38, 'hullBlue']] as const) {
      this.vbox(k, x, HARBOUR_SEA_Y + 0.35, -49.5, 6, 1.1, 2.3);
      this.vbox('hullWhite', x + 0.8, HARBOUR_SEA_Y + 1.25, -49.5, 2, 0.9, 1.6);
    }
    for (let i = 0; i < 22; i++) this.geo('quayStone', new THREE.DodecahedronGeometry(2.2, 0), 64 + i * 0.4, HARBOUR_SEA_Y, -50 - i * 4.2, this.rnd() * 3, this.rnd() * 3, 0);
    this.geo('awningWhite', new THREE.CylinderGeometry(1.1, 1.4, 7, 10), 72, 3, -142);
    this.geo('awningRed', new THREE.CylinderGeometry(1.15, 1.15, 1.4, 10), 72, 5.2, -142);

    // ===== rooftop row: five flat-roofed houses with 2 m alleys (the chase route)
    const ROOF_H = [6, 6.6, 6, 7, 6.4];
    for (let i = 0; i < 5; i++) {
      const x1 = -30 - i * 10, x0 = x1 - 8;
      house(hk[i], x0, x1, -30, -20, ROOF_H[i], false);
      this.vbox('raw', (x0 + x1) / 2, ROOF_H[i] + 0.05, -25, 8, 0.1, 10);
      // rooftop clutter kept off the running line (z −25)
      this.solid('steel', x0 + 2, ROOF_H[i] + 0.6, -21.6, 1.4, 1.2, 1.4);                 // water tank
      this.vbox('awningWhite', x0 + 5.5, ROOF_H[i] + 1.1, -28.6, 0.04, 1.0, 1.8);          // laundry
    }
    // exterior stair up to the first roof (east side of house 1)
    stairs('quayStone', -28.6, -8, 3, 1.4, 0, 20, 0.3, 0.6);
    box('quayStone', -30, -27.9, 0, 6, -23, -20);
    // link the last roof towards the site: a plank on trestles over the street onto the scaffold
    // (the courier jumps it; the gap is 2.4 m with a 1 m drop)

    // ===== construction site (TRESPASS): fence, yard, concrete frame, scaffolds, tower crane
    const SX0 = -135, SX1 = -84, SZ0 = -72, SZ1 = 10;
    this.wallX('steel', SZ1, SX0, SX1, 0, 2.6, 0.12, [[-100, -92, 2.6]]);
    this.wallX('steel', SZ0, SX0, SX1, 0, 2.6, 0.12);
    this.wallZ('steel', SX0, SZ0, SZ1, 0, 2.6, 0.12);
    this.wallZ('steel', SX1, SZ0, SZ1, 0, 2.6, 0.12, [[-44, -36, 2.6]]);
    // blue tarp sheets on the inside of the east fence – never across the gate opening (z −44…−36)
    for (let z = SZ0; z < SZ1; z += 10) {
      for (const [a, b] of [[z + 0.2, Math.min(z + 9.8, -44)], [Math.max(z + 0.2, -36), z + 9.8]]) {
        if (b - a > 0.5) this.vbox('tarp', SX1 - 0.08, 1.3, (a + b) / 2, 0.02, 2.2, b - a);
      }
    }
    this.label('SITE · NO ENTRY', SX1 + 0.2, 2.2, -32, Math.PI / 2, 4.5, '#c8392f', 'rgba(244,241,232,0.95)');
    // building frame x −120..−94, z −45..−20; L1 top 5.4, L2 (roof) top 10.8
    const BX0 = -120, BX1 = -94, BZ0 = -45, BZ1 = -20;
    box('raw', BX0, BX1, 5.05, 5.4, BZ0, BZ1);
    // L2 slab with a stair hole x −107.5..−97.5, z −43.2..−40.8
    box('raw', BX0, BX1, 10.45, 10.8, BZ0, -43.2);
    box('raw', BX0, BX1, 10.45, 10.8, -40.8, BZ1);
    box('raw', BX0, -107.5, 10.45, 10.8, -43.2, -40.8);
    box('raw', -97.5, BX1, 10.45, 10.8, -43.2, -40.8);
    for (const x of [-119.6, -107, -94.4]) for (const z of [-44.6, -32.5, -20.4]) {
      box('raw', x - 0.25, x + 0.25, 0, 5.05, z - 0.25, z + 0.25);
      box('raw', x - 0.25, x + 0.25, 5.4, 10.45, z - 0.25, z + 0.25);
    }
    for (const x of [-119.6, -107, -94.4]) this.vbox('steel', x, 11.6, -44.6, 0.06, 1.6, 0.06);   // rebar stubs
    stairs('raw', -97.5, -42, 1, 2.4, 5.4, 18, 0.3, 0.55);                // L1 → L2 (rising west)
    stairs('steel', -112.3, -9.2, 3, 1.4, 0, 18, 0.3, 0.6);              // ground → L1 (exterior, rising north)
    // scaffold walkway from the last house roof onto L1 (z −27..−23)
    box('plank', -94, -80.4, 5.1, 5.4, -27, -23);
    for (let x = -93.5; x <= -80.5; x += 3.25) for (const z of [-27, -23]) this.vbox('steel', x, 2.55, z, 0.07, 5.1, 0.07);
    for (const z of [-27.05, -22.95]) this.vbox('steel', -87.2, 6.4, z, 13.6, 0.06, 0.06);
    // stacked materials on the floors (cover for the courier + the player)
    this.crate(-114, -26, 1.4, 0.2, 5.4); this.crate(-101, -36, 1.6, 0, 5.4); this.crate(-116, -38, 1.2, 0.5, 10.8);
    box('steel', -104, -100, 5.4, 6.3, -24, -22);       // rebar pile
    // tower crane: mast at (−108, −56), jib along z at x −108, walkway top 14.4
    box('craneYellow', -109, -107, 0, 14.1, -57, -55);
    for (let y = 1; y < 14; y += 2) { this.vbox('steel', -108, y, -55.98, 2.06, 0.12, 0.06); this.vbox('steel', -108, y, -57.02, 2.06, 0.12, 0.06); }
    box('craneYellow', -108.7, -107.3, 14.15, 14.4, -62, -41);           // jib walkway north part
    box('craneYellow', -108.7, -107.3, 14.15, 14.4, -33.4, 2);           // jib walkway to the tip
    for (const [z0, z1] of [[-62, -41], [-33.4, 2]]) for (const x of [-108.75, -107.25]) box('craneYellow', x - 0.04, x + 0.04, 14.4, 15.45, z0, z1);
    box('craneYellow', -108.75, -107.25, 14.4, 15.45, 1.96, 2.04);       // end rail at the tip
    this.vbox('craneYellow', -108, 16.4, -35, 0.3, 0.3, 74);              // top chord
    for (let z = -71; z <= 1; z += 3) this.vbox('craneYellow', -108, 15.9, z, 0.12, 1.0, 0.12);
    this.vbox('craneYellow', -108, 15.4, -66, 1.6, 0.3, 9);               // counter-jib
    this.vbox('raw', -108, 13.9, -69, 2.2, 1.6, 3);                       // counterweight
    this.vbox('houseE', -106.4, 15.2, -54.5, 1.7, 1.8, 2);                // operator cab
    this.vbox('glassDay', -105.54, 15.4, -54.5, 0.04, 1.0, 1.8);
    this.vbox('steel', -108, 14.4 + 2.8, -56, 0.4, 3.6, 0.4);            // apex
    this.vbox('black', -108, 13.75, -6, 1.2, 0.4, 1.6);                   // trolley
    this.vbox('black', -108, 8.4, -6, 0.04, 10.6, 0.04);                  // hoist cable
    this.solid('crate', -108, 2.4, -6, 1.8, 1.2, 1.8);                    // hanging load (high enough to walk under? no – it blocks)
    stairs('steel', -108, -40.6, 2, 1.4, 10.8, 12, 0.3, 0.6);            // roof → jib (rising south)
    this.label('KESTREL CONSTRUCTION', -108, 17.4, -20, Math.PI / 2, 9, '#1a1a1a', 'rgba(240,178,28,0.95)');
    // yard props: containers, sand, cement mixer, dumpsters (body hiding)
    for (const [x, z, k, yaw] of [[-126, -16, 'contBlue', 0], [-126, -10, 'contRed', 0], [-126, -13, 'contGreen', 0.04], [-90, -62, 'contRed', Math.PI / 2], [-128, -62, 'contBlue', 0]] as const) {
      const y = k === 'contGreen' ? 3.9 : 1.3;
      this.solid(k, x, y, z, 6, 2.6, 2.4, yaw);
    }
    this.geo('sand' in this.mats ? 'sand' : 'siteDirt', new THREE.ConeGeometry(3, 1.8, 10), -96, 0.9, 2);
    world.add({ cx: -96, cz: 2, hx: 2.2, hz: 2.2, minY: 0, maxY: 1.2 });
    this.solid('craneYellow', -116, 1, 0, 2.2, 2, 1.6);
    this.dumpster(-131, -40, Math.PI / 2); this.dumpster(-88, 4, 0); this.dumpster(-131, -30, Math.PI / 2);
    this.crate(-100, 6); this.crate(-102, 6.2, 1.2, 0.4); this.crate(-122, -66); this.crate(-120.4, -66.3, 1.2, 0.3);

    // ===== zones
    const zones: Zone[] = [
      { name: 'Construction Site', type: ZoneType.TRESPASS, x0: SX0, x1: SX1, z0: SZ0, z1: SZ1, y0: -1, y1: 40, indoors: false },
      { name: 'Old Town Rooftops', type: ZoneType.PUBLIC, x0: -80, x1: -27, z0: -31, z1: -19, y0: 3, y1: 14, indoors: false },
      { name: 'North Pier', type: ZoneType.PUBLIC, x0: -64, x1: -56, z0: -83, z1: -44, y0: -1, y1: 6, indoors: false },
      { name: 'Harbour Plaza', type: ZoneType.PUBLIC, x0: -26, x1: 26, z0: -45, z1: 0, y0: -1, y1: 20, indoors: false },
    ];

    this.batch.flush(this.scene);

    // ===== navigation graph (ground level)
    const nav = new NavGraph();
    const fits = (x: number, y: number, z: number) => {
      const g = world.groundHeight(x, z, y + 0.6, 0.3);
      if (Math.abs(g - y) > 0.15) return false;
      return !world.overlapsCircle(x, z, 0.5, y + 0.4, y + 1.7);
    };
    for (let x = -138.5; x <= 58.5; x += 3) for (let z = -73.5; z <= 60; z += 3) if (fits(x, 0, z)) nav.addNode(V(x, z));
    for (let z = -80; z <= -47; z += 3) if (fits(-60, 0, z)) nav.addNode(V(-60, z));
    for (const p of this.doorNodes) if (fits(p.x, p.y, p.z)) nav.addNode(p);
    nav.autoLink(world, 4.6);

    // ===== the courier's escape route (kinematic; jump flags arc between roofs)
    const R = (x: number, y: number, z: number, jump = false): RunnerPoint => ({ p: new THREE.Vector3(x, y, z), jump });
    const runner: RunnerPoint[] = [
      R(-6, 0, -24), R(-12, 0, -17), R(-20, 0, -10), R(-28.6, 0, -7.4), R(-28.6, 6, -20.2), R(-29.2, 6, -22), R(-32, 6, -25), R(-37.7, 6, -25),
      R(-40.3, 6.6, -25, true), R(-47.7, 6.6, -25), R(-50.3, 6, -25, true), R(-57.7, 6, -25), R(-60.3, 7, -25, true), R(-67.7, 7, -25),
      R(-70.3, 6.4, -25, true), R(-77.7, 6.4, -25), R(-80.9, 5.4, -25, true), R(-95, 5.4, -25), R(-100, 5.4, -30), R(-97, 5.4, -42),
      R(-107.2, 10.8, -42), R(-108, 10.8, -40.9), R(-108, 14.4, -33.6), R(-108, 14.4, -20), R(-108, 14.4, 0.9),
    ];

    // ===== people
    const guards: GuardSpec[] = [
      { name: 'Silas Marrow', role: 'courier', type: 'guard', enforcer: false, pos: V(-6, -24), yaw: -Math.PI / 2, patrol: [], runner },
      { name: 'Bodyguard Dex', role: 'bodyguard', type: 'guard', enforcer: false, pos: V(-8.6, -21.4), yaw: Math.PI * 0.8, patrol: [] },
      { name: 'Bodyguard Rhee', role: 'bodyguard', type: 'guard', enforcer: false, pos: V(-3.2, -27.4), yaw: 0.3, patrol: [] },
      { name: 'Quay Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-30, -41), yaw: -Math.PI / 2, patrol: [V(-30, -41), V(10, -41)] },
      { name: 'Pier Watch', role: 'smg', type: 'guard', enforcer: false, pos: V(-60, -58), yaw: Math.PI, patrol: [] },
      { name: 'Site Gate', role: 'heavy', type: 'guard', enforcer: false, pos: V(-87.5, -40), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Yard Patrol', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-90, -5), yaw: Math.PI / 2, patrol: [V(-90, -5), V(-129, -5), V(-129, -52), V(-90, -52)] },
      { name: 'Container Patrol', role: 'smg', type: 'guard', enforcer: false, pos: V(-121, 4), yaw: -Math.PI / 2, patrol: [V(-121, 4), V(-100, 2), V(-100, -14)] },
      { name: 'Site Foreman', role: 'officer', type: 'officer', enforcer: false, pos: V(-104, -30), yaw: 0, patrol: [V(-112, -38), V(-100, -26)] },
      { name: 'Roof Lookout', role: 'sniper', type: 'guard', enforcer: false, pos: V(-117, -23, 10.8), yaw: -Math.PI / 2, patrol: [] },
      { name: 'Crane Watch', role: 'rifleman', type: 'guard', enforcer: false, pos: V(-112, -60), yaw: Math.PI, patrol: [V(-112, -60), V(-96, -66)] },
    ];

    const dummyGate = new Destructible('gate', new THREE.Group(), [], 1, 0, false);
    const far = V(0, 0, -999);
    return {
      zones: new ZoneMap(zones),
      lights: this.lights,
      containers: this.containers,
      doors: this.doors,
      nav,
      guards,
      cameras: [],
      turrets: [],
      interceptorSpawns: [],
      road: [],
      coverPoints: this.cover,
      gate: dummyGate,
      gateOpenVisual: new THREE.Group(),
      roadblocks: [],
      destructibles: this.destructibles,
      searchlights: [],
      playerStart: { pos: V(0, 47), yaw: 0 },
      carStart: { pos: V(0, 60, -500), yaw: 0 },
      mainframe: far.clone().setY(-500),
      mainframeGlow: [],
      hostage: { pos: far.clone().setY(-500), yaw: 0 },
      extraction: V(-58.2, -72),
      courtyardEntry: V(-6, -24),
      alarmLights: [],
      boomBarrier: new THREE.Group(),
      daylight: true,
    };
  }
}
