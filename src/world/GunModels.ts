import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural firearm models shared by guards, ground pickups and the first-person viewmodel.
 * Each gun is ONE merged, vertex-coloured BufferGeometry (one draw call), cached per kind.
 * Frame: origin at the top of the pistol grip (where the firing hand sits), barrel toward -Z, +Y up,
 * real-world metres.
 */
export type LongGun = 'rifle' | 'smg' | 'shotgun' | 'sniper';
export type GunModelKind = LongGun | 'pistol';

const C = {
  steel: 0x2a2d31, black: 0x121315, polymer: 0x18191b, dark: 0x0b0c0d, edge: 0x4a4e55,
  tan: 0x6e6350, wood: 0x5b3a22, woodDark: 0x3e2716, glass: 0x1f3a4a, brass: 0xb08a3a, red: 0xff2a1a, rubber: 0x0a0a0a,
};

class GunBuilder {
  private parts: THREE.BufferGeometry[] = [];
  private col = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  add(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    g.applyMatrix4(this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1)));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    this.col.setHex(color);
    for (let i = 0; i < n; i++) { c[i * 3] = this.col.r; c[i * 3 + 1] = this.col.g; c[i * 3 + 2] = this.col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.parts.push(g);
    if (geo !== g) geo.dispose();
    return this;
  }
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }
  /** Cylinder along Z. */
  tube(r0: number, r1: number, len: number, color: number, x = 0, y = 0, z = 0, seg = 12, open = false): this {
    return this.add(new THREE.CylinderGeometry(r1, r0, len, seg, 1, open), color, x, y, z, Math.PI / 2);
  }
  ball(r: number, color: number, x = 0, y = 0, z = 0): this {
    return this.add(new THREE.SphereGeometry(r, 8, 6), color, x, y, z);
  }
  /** Picatinny rail with teeth, along Z centred at z. */
  rail(len: number, x: number, y: number, z: number): this {
    this.box(0.021, 0.007, len, C.black, x, y, z);
    const n = Math.floor(len / 0.012);
    for (let i = 0; i < n; i++) this.box(0.023, 0.005, 0.005, C.dark, x, y + 0.005, z - len / 2 + 0.006 + i * 0.012);
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    this.parts.forEach((p) => p.dispose());
    g.computeBoundingSphere();
    return g;
  }
}

function rifle(B: GunBuilder): void {
  B.box(0.05, 0.058, 0.3, C.steel, 0, 0.036, -0.06);              // upper receiver
  B.box(0.044, 0.04, 0.2, C.black, 0, -0.008, -0.03);              // lower receiver
  B.box(0.002, 0.02, 0.06, C.dark, 0.026, 0.04, -0.04);            // ejection port
  B.box(0.012, 0.008, 0.03, C.edge, 0.028, 0.026, 0.02);           // bolt release
  B.box(0.014, 0.01, 0.04, C.black, 0, 0.068, 0.07);              // charging handle
  B.tube(0.028, 0.028, 0.29, C.polymer, 0, 0.036, -0.355, 8);      // octagonal handguard
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) B.box(0.003, 0.012, 0.03, C.dark, s * 0.028, 0.036, -0.26 - i * 0.045); // M-LOK slots
  B.rail(0.56, 0, 0.068, -0.2);
  B.tube(0.009, 0.009, 0.16, C.dark, 0, 0.036, -0.575);            // barrel
  B.tube(0.016, 0.016, 0.065, C.black, 0, 0.036, -0.68, 10);      // muzzle brake
  for (const s of [-1, 1]) B.box(0.004, 0.02, 0.012, C.dark, s * 0.015, 0.036, -0.67);
  B.box(0.012, 0.035, 0.012, C.black, 0, 0.09, -0.46);             // folding front sight
  // curved 30-rd magazine
  for (let i = 0; i < 4; i++) B.box(0.026, 0.048, 0.064, C.polymer, 0, -0.045 - i * 0.044, -0.07 - i * i * 0.006 - i * 0.008, -0.1 - i * 0.12);
  B.box(0.03, 0.012, 0.07, C.black, 0, -0.218, -0.135, -0.5);      // floor plate
  B.box(0.03, 0.1, 0.046, C.polymer, 0, -0.065, 0.035, 0.32);      // pistol grip
  for (let i = 0; i < 3; i++) B.box(0.032, 0.004, 0.003, C.dark, 0, -0.04 - i * 0.025, 0.06 + i * 0.008, 0.32);
  B.box(0.006, 0.004, 0.06, C.black, 0, -0.04, -0.012);            // trigger guard
  B.box(0.004, 0.02, 0.004, C.edge, 0, -0.03, -0.005, 0.3);       // trigger
  B.tube(0.015, 0.015, 0.2, C.black, 0, 0.022, 0.18, 10);         // buffer tube
  B.box(0.044, 0.085, 0.16, C.polymer, 0, 0.0, 0.27);              // stock
  B.box(0.046, 0.1, 0.02, C.rubber, 0, -0.005, 0.355);             // butt pad
  B.box(0.03, 0.03, 0.11, C.polymer, 0, 0.05, 0.26);               // cheek riser
  // red-dot / holo sight
  B.box(0.03, 0.016, 0.07, C.black, 0, 0.08, -0.1);
  for (const z of [-0.135, -0.068]) B.box(0.044, 0.008, 0.01, C.black, 0, 0.086, z);  // window frames (open, so you can sight through)
  B.box(0.004, 0.05, 0.06, C.black, 0.02, 0.112, -0.1).box(0.004, 0.05, 0.06, C.black, -0.02, 0.112, -0.1);
  B.box(0.044, 0.006, 0.075, C.black, 0, 0.138, -0.1);
}

function smg(B: GunBuilder): void {
  B.box(0.048, 0.07, 0.28, C.black, 0, 0.03, -0.07);
  B.box(0.05, 0.02, 0.2, C.steel, 0, 0.072, -0.06);
  B.rail(0.18, 0, 0.085, -0.06);
  B.box(0.002, 0.018, 0.05, C.dark, 0.025, 0.04, -0.03);
  B.box(0.01, 0.012, 0.03, C.edge, -0.028, 0.05, -0.17);           // cocking tube
  B.tube(0.02, 0.022, 0.06, C.black, 0, 0.03, -0.24);
  B.tube(0.024, 0.024, 0.2, C.dark, 0, 0.03, -0.37, 14);          // suppressor
  for (let i = 0; i < 6; i++) B.tube(0.0245, 0.0245, 0.004, C.edge, 0, 0.03, -0.29 - i * 0.03, 14);
  B.box(0.028, 0.17, 0.038, C.polymer, 0, -0.08, -0.09, 0.12);      // straight magazine
  B.box(0.03, 0.095, 0.044, C.polymer, 0, -0.06, 0.04, 0.3);
  B.box(0.006, 0.004, 0.055, C.black, 0, -0.03, -0.01);
  for (const s of [-1, 1]) B.box(0.006, 0.006, 0.22, C.steel, s * 0.018, 0.02, 0.17); // wire stock
  B.box(0.04, 0.08, 0.012, C.rubber, 0, 0.0, 0.28);
  B.box(0.024, 0.024, 0.05, C.black, 0, 0.1, -0.06);                // compact red dot
  for (const s of [-1, 1]) B.box(0.004, 0.03, 0.01, C.black, s * 0.012, 0.12, -0.08);
}

function shotgun(B: GunBuilder): void {
  B.box(0.05, 0.066, 0.22, C.black, 0, 0.026, -0.05);
  B.box(0.002, 0.03, 0.08, C.dark, 0.026, 0.03, -0.06);
  B.tube(0.012, 0.012, 0.56, C.steel, 0, 0.04, -0.44);              // barrel
  B.ball(0.004, C.brass, 0, 0.054, -0.715);                          // bead sight
  B.tube(0.013, 0.013, 0.48, C.black, 0, 0.007, -0.4);              // tube magazine
  B.tube(0.012, 0.012, 0.03, C.edge, 0, 0.007, -0.65);
  B.tube(0.024, 0.026, 0.17, C.wood, 0, 0.01, -0.34, 12);           // pump forend
  for (let i = 0; i < 6; i++) B.tube(0.0265, 0.0265, 0.006, C.woodDark, 0, 0.01, -0.28 - i * 0.024, 12);
  B.box(0.03, 0.1, 0.05, C.wood, 0, -0.065, 0.04, 0.35);
  B.box(0.044, 0.07, 0.24, C.wood, 0, -0.03, 0.2, -0.12);           // stock
  B.box(0.046, 0.1, 0.02, C.rubber, 0, -0.06, 0.32, -0.12);
  B.box(0.006, 0.004, 0.06, C.black, 0, -0.03, -0.01);
  for (const s of [-1, 1]) B.box(0.004, 0.018, 0.008, C.black, s * 0.01, 0.068, 0.03); // ghost-ring ears
  B.tube(0.008, 0.008, 0.004, C.black, 0, 0.068, 0.03);
}

function sniper(B: GunBuilder): void {
  B.tube(0.022, 0.022, 0.24, C.steel, 0, 0.035, -0.04, 14);        // round action
  B.box(0.046, 0.05, 0.3, C.tan, 0, 0.0, -0.08);                     // chassis
  B.box(0.05, 0.045, 0.3, C.tan, 0, 0.012, -0.33);                   // forend
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) B.box(0.003, 0.016, 0.04, C.dark, s * 0.026, 0.012, -0.25 - i * 0.055);
  B.tube(0.013, 0.011, 0.62, C.dark, 0, 0.035, -0.6);                // heavy barrel
  B.tube(0.017, 0.017, 0.07, C.black, 0, 0.035, -0.94, 10);         // brake
  // bolt handle on the right
  B.box(0.05, 0.008, 0.008, C.steel, 0.035, 0.04, 0.04, 0, 0, -0.4).ball(0.011, C.black, 0.058, 0.03, 0.04);
  // scope: tube, bells, turrets, rings
  B.tube(0.016, 0.016, 0.24, C.black, 0, 0.1, -0.08, 14);
  B.tube(0.027, 0.018, 0.09, C.black, 0, 0.1, -0.24, 16);
  B.tube(0.02, 0.024, 0.05, C.black, 0, 0.1, 0.06, 16);
  B.add(new THREE.CircleGeometry(0.024, 16), C.glass, 0, 0.1, -0.286, 0, Math.PI);
  B.tube(0.012, 0.012, 0.025, C.black, 0, 0.125, -0.08).add(new THREE.CylinderGeometry(0.012, 0.012, 0.025, 10), C.black, 0.025, 0.1, -0.08, 0, 0, Math.PI / 2);
  for (const z of [-0.14, -0.01]) B.box(0.036, 0.05, 0.018, C.black, 0, 0.075, z);
  B.box(0.03, 0.1, 0.05, C.polymer, 0, -0.065, 0.06, 0.35);         // grip
  B.box(0.006, 0.004, 0.06, C.black, 0, -0.03, 0.0);
  B.box(0.04, 0.11, 0.26, C.tan, 0, -0.02, 0.26);                    // skeleton stock
  B.box(0.042, 0.03, 0.12, C.tan, 0, 0.05, 0.26);
  B.box(0.044, 0.13, 0.02, C.rubber, 0, -0.025, 0.4);
  B.box(0.03, 0.08, 0.04, C.polymer, 0, -0.06, -0.05, 0.05);          // box magazine
  for (const s of [-1, 1]) B.box(0.008, 0.008, 0.18, C.black, s * 0.012, -0.022, -0.45, 0, s * 0.06, 0); // folded bipod
}

function pistol(B: GunBuilder): void {
  B.box(0.03, 0.032, 0.19, C.black, 0, 0.022, -0.065);
  for (let i = 0; i < 6; i++) B.box(0.031, 0.022, 0.003, C.dark, 0, 0.022, 0.0 + i * 0.006 - 0.005);
  B.box(0.028, 0.022, 0.15, C.polymer, 0, -0.002, -0.055);
  B.box(0.028, 0.1, 0.045, C.polymer, 0, -0.05, 0.012, 0.25);
  B.box(0.006, 0.004, 0.05, C.black, 0, -0.018, -0.03);
  B.tube(0.005, 0.005, 0.02, C.dark, 0, 0.024, -0.162);
}

const BUILDERS: Record<GunModelKind, (b: GunBuilder) => void> = { rifle, smg, shotgun, sniper, pistol };
const cache = new Map<GunModelKind, THREE.BufferGeometry>();

/** Shared merged geometry (with a `color` attribute) for a gun kind. */
export function gunGeometry(kind: GunModelKind): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (!g) { const B = new GunBuilder(); BUILDERS[kind](B); g = B.build(); cache.set(kind, g); }
  return g;
}

/** Muzzle tip in the gun frame. */
export const MUZZLE_Z: Record<GunModelKind, number> = { rifle: -0.72, smg: -0.48, shotgun: -0.72, sniper: -0.98, pistol: -0.17 };
/** Height of the sight line above the grip origin (ADS alignment). */
export const SIGHT_Y: Record<GunModelKind, number> = { rifle: 0.112, smg: 0.12, shotgun: 0.068, sniper: 0.1, pistol: 0.05 };
/** Where the support hand grabs the gun (gun frame). */
export const SUPPORT: Record<GunModelKind, [number, number, number]> = {
  rifle: [0, -0.01, -0.33], smg: [0, -0.06, -0.16], shotgun: [0, -0.02, -0.34], sniper: [0, -0.02, -0.32], pistol: [0, -0.04, 0],
};

export function gunMesh(kind: GunModelKind, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(gunGeometry(kind), mat);
}
