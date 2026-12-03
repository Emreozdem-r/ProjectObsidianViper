import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gunMesh, MUZZLE_Z } from '../world/GunModels';

export type Outfit = 'guard' | 'smg' | 'heavy' | 'sniper' | 'officer' | 'zoktay' | 'stripped' | 'agent' | 'civilian' | 'boss';
export type GunKind = 'rifle' | 'smg' | 'shotgun' | 'sniper' | 'pistol' | 'none';

/** Colour slots – every vertex remembers its slot so outfits can be recoloured in place. */
const SLOTS = ['torso', 'vest', 'legs', 'skin', 'hair', 'accent', 'boots', 'hat', 'gear', 'dark', 'shirt', 'eye', 'hair2', 'lips', 'denim', 'silver', 'patch'] as const;
type Slot = typeof SLOTS[number];
type Palette = Record<Slot, number>;

const base: Palette = {
  torso: 0x2f3a2a, vest: 0x121512, legs: 0x252b22, skin: 0xb58468, hair: 0x1a120c, accent: 0xd9a441,
  boots: 0x0c0c0c, hat: 0x1a1f18, gear: 0x30342c, dark: 0x0e0f10, shirt: 0xe8e6df, eye: 0x0a0a0a,
  hair2: 0x1a120c, lips: 0x8a5a50, denim: 0x5a6f8c, silver: 0xc8ccd2, patch: 0x8a1a1a,
};
const PALETTES: Record<Outfit, Palette> = {
  guard: { ...base },
  smg: { ...base, torso: 0x23282e, legs: 0x1b1f24, vest: 0x0f1113, gear: 0x2a2f36, hat: 0x0e0f10, skin: 0x9a6e54 },
  heavy: { ...base, torso: 0x3a3a30, legs: 0x2a2a22, vest: 0x1c1d1a, gear: 0x4a4b40, hat: 0x2d2f28, skin: 0xc89478, accent: 0xc02a1a },
  sniper: { ...base, torso: 0x3b3a2c, legs: 0x34332a, vest: 0x2a2a20, gear: 0x4d4a36, hat: 0x3f3d2e, skin: 0xa57a5c },
  officer: { ...base, torso: 0x3a3c42, legs: 0x1c1d21, vest: 0x2b2c30, hat: 0x5a0f14, skin: 0xc49a7c, hair: 0x2a2018, accent: 0xb0151f, gear: 0xb08a3a },
  // original character: Isadora Vane – emerald trench coat, copper hair in a low knot
  // Vera: long black-to-electric-blue hair, black velvet halter top, denim shorts
  zoktay: { ...base, torso: 0x0c0b10, vest: 0x0c0b10, legs: 0xe6c0ac, skin: 0xe9c4b0, hair: 0x15121c, hair2: 0x2a76ff, accent: 0xc8ccd2, boots: 0x0c0c0e, gear: 0x0c0b10, shirt: 0xe9c4b0, lips: 0xc85a78, denim: 0x8aa0bf, eye: 0x2a1a14 },
  agent: { ...base, torso: 0x141518, vest: 0x0d0e10, legs: 0x141518, skin: 0xc89a7c, hair: 0x15100c, accent: 0x101010, gear: 0x141518, boots: 0x050505 },
  civilian: { ...base, torso: 0xe9e2d0, vest: 0xe9e2d0, gear: 0xe9e2d0, legs: 0x6b5a44, hat: 0x2a1c12, hair: 0x2a1c12, skin: 0xc8946e, boots: 0x3a2618, accent: 0xe9e2d0 },
  stripped: { ...base, torso: 0xd8d4cc, vest: 0xd8d4cc, gear: 0xd8d4cc, legs: 0x4a4a52, hat: 0x1a120c, accent: 0xd8d4cc },
  // the Syndicate chairman: charcoal overcoat, ivory roll-neck, silver hair
  boss: { ...base, torso: 0x24282e, vest: 0x15171b, legs: 0x1e2126, shirt: 0xe6e1d6, skin: 0xd2a88c, hair: 0xc9c9c6, accent: 0x9a7a3a, gear: 0x24282e, boots: 0x0a0a0a, dark: 0xe6e1d6 },
};

/** Operation III: the summit garrison wears white / grey arctic camouflage. Call before any rig is built. */
export function applyArcticPalettes(): void {
  Object.assign(PALETTES.guard, { torso: 0xdadfe5, legs: 0xc3c9d1, vest: 0x5d656e, gear: 0x7d858e, hat: 0xe9ecef, skin: 0xc49478 });
  Object.assign(PALETTES.smg, { torso: 0x9ea6b0, legs: 0x8a929c, vest: 0x2e3338, gear: 0x4a5058, hat: 0xd8dce1 });
  Object.assign(PALETTES.heavy, { torso: 0xbfc5cc, legs: 0xa9b0b8, vest: 0x4a5058, gear: 0x6c747d, hat: 0x8e959e });
  Object.assign(PALETTES.sniper, { torso: 0xe8ebee, legs: 0xdfe3e8, vest: 0xcfd4da, gear: 0xe1e5ea, hat: 0xf1f3f5 });
  Object.assign(PALETTES.officer, { torso: 0x2a3242, legs: 0x1c2230, vest: 0x222a38, hat: 0x3a3f48, accent: 0x9fc6d9 });
}

class PartBuilder {
  private parts = new Map<THREE.Object3D, { g: THREE.BufferGeometry; slot: number }[]>();
  add(joint: THREE.Object3D, geo: THREE.BufferGeometry, slot: Slot, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    let arr = this.parts.get(joint);
    if (!arr) { arr = []; this.parts.set(joint, arr); }
    arr.push({ g, slot: SLOTS.indexOf(slot) });
  }
  build(mat: THREE.Material, pal: Palette): { mesh: THREE.Mesh; slots: Uint8Array }[] {
    const out: { mesh: THREE.Mesh; slots: Uint8Array }[] = [];
    for (const [joint, list] of this.parts) {
      const merged = mergeGeometries(list.map((p) => p.g), false);
      if (!merged) continue;
      const n = merged.attributes.position.count;
      const slots = new Uint8Array(n);
      let o = 0;
      for (const p of list) { const c = p.g.attributes.position.count; slots.fill(p.slot, o, o + c); o += c; }
      merged.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const mesh = new THREE.Mesh(merged, mat);
      joint.add(mesh);
      out.push({ mesh, slots });
      list.forEach((p) => p.g.dispose());
      recolor(mesh, slots, pal);
    }
    return out;
  }
}

function recolor(mesh: THREE.Mesh, slots: Uint8Array, pal: Palette): void {
  const col = mesh.geometry.attributes.color as THREE.BufferAttribute;
  const c = new THREE.Color();
  const cache = SLOTS.map((s) => c.setHex(pal[s]).clone());
  for (let i = 0; i < slots.length; i++) { const k = cache[slots[i]]; col.setXYZ(i, k.r, k.g, k.b); }
  col.needsUpdate = true;
}

let _fabric: THREE.CanvasTexture | null = null;
/** Subtle weave / grain (grey ~0.8–1.0) – multiplies vertex colours, gives cloth & gear surface detail. */
function fabricTexture(): THREE.CanvasTexture {
  if (_fabric) return _fabric;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 236 : 222;
    const v = weave + (Math.random() - 0.5) * 26;
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v)); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  _fabric = new THREE.CanvasTexture(c);
  _fabric.wrapS = _fabric.wrapT = THREE.RepeatWrapping;
  _fabric.repeat.set(3, 3);
  return _fabric;
}

// shared primitive geometries
const G = {
  cap: (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 8),
  sph: (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h),
  box: (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d),
  cyl: (rt: number, rb: number, h: number, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s),
};

/**
 * Jointed humanoid. All parts on a joint are merged into one vertex-coloured mesh, so a
 * detailed character costs ~12 draw calls. Feet at y=0, faces -Z.
 */
export class Humanoid {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly head = new THREE.Group();
  readonly lArm = new THREE.Group(); readonly rArm = new THREE.Group();
  readonly lFore = new THREE.Group(); readonly rFore = new THREE.Group();
  readonly lLeg = new THREE.Group(); readonly rLeg = new THREE.Group();
  readonly lShin = new THREE.Group(); readonly rShin = new THREE.Group();
  readonly gun = new THREE.Group();
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04, map: fabricTexture(), bumpMap: fabricTexture(), bumpScale: 1.2 });
  private static gunMatShared = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.7, envMapIntensity: 1.3 });
  private gunMat = Humanoid.gunMatShared;
  private meshes: { mesh: THREE.Mesh; slots: Uint8Array }[] = [];
  private walkPhase = 0;
  private fallT = 0;
  outfit: Outfit;
  female: boolean;
  readonly gunKind: GunKind;

  constructor(outfit: Outfit, opts: { female?: boolean; armed?: boolean; gun?: GunKind } = {}) {
    this.outfit = outfit;
    this.female = !!opts.female;
    this.gunKind = opts.armed === false ? 'none' : (opts.gun ?? (outfit === 'officer' || outfit === 'zoktay' ? 'pistol' : 'rifle'));
    const B = new PartBuilder();
    const f = this.female ? 0.86 : 1;
    const heavy = outfit === 'heavy' ? 1.12 : 1;

    this.root.add(this.body);
    this.body.add(this.hips);
    this.hips.position.y = 0.97;
    this.hips.add(this.chest);
    this.chest.position.y = 0.06;
    this.chest.add(this.head);
    this.head.position.y = 0.6;

    // ---- pelvis & belt
    B.add(this.hips, G.cyl(0.165 * f, 0.15 * f, 0.22, 12), 'legs', 0, -0.02, 0, 0, 0, 0, 1, 1, 0.72);
    B.add(this.hips, G.cyl(0.172 * f, 0.172 * f, 0.055, 12), 'dark', 0, 0.07, 0, 0, 0, 0, 1, 1, 0.74);
    B.add(this.hips, G.box(0.06, 0.045, 0.02), 'accent', 0, 0.07, -0.125);
    // ---- torso (tapered), shoulders, collar
    B.add(this.chest, G.cyl(0.205 * f * heavy, 0.16 * f, 0.5, 12), 'torso', 0, 0.27, 0, 0, 0, 0, 1, 1, 0.66);
    const zk = outfit === 'zoktay';
    for (const s of [-1, 1]) B.add(this.chest, G.sph(0.085 * heavy), zk ? 'skin' : 'torso', s * 0.2 * f * heavy, 0.48, 0);
    B.add(this.chest, G.cyl(0.075, 0.09, 0.06, 10), outfit === 'agent' || outfit === 'boss' ? 'shirt' : zk ? 'skin' : 'torso', 0, 0.54, 0);

    // ---- outfit specific torso gear
    if (outfit === 'guard' || outfit === 'smg' || outfit === 'heavy' || outfit === 'sniper' || outfit === 'stripped') {
      B.add(this.chest, G.box(0.4 * heavy, 0.36, 0.29 * heavy), 'vest', 0, 0.31, 0);
      for (let k = -1; k <= 1; k++) B.add(this.chest, G.box(0.08, 0.11, 0.05), 'gear', k * 0.1, 0.22, -0.16 * heavy);
      B.add(this.chest, G.box(0.07, 0.12, 0.05), 'dark', 0.15, 0.44, -0.14); // radio
      B.add(this.chest, G.cyl(0.006, 0.006, 0.12, 4), 'dark', 0.17, 0.55, -0.14);
      for (const s of [-1, 1]) B.add(this.chest, G.box(0.03, 0.34, 0.31 * heavy), 'gear', s * 0.14, 0.33, 0); // plate-carrier side straps
      B.add(this.chest, G.box(0.3, 0.34, 0.12), 'gear', 0, 0.3, 0.19); // back pack / hydration
      B.add(this.chest, G.box(0.14, 0.06, 0.13), 'dark', 0, 0.48, 0.2);
      B.add(this.chest, G.box(0.36 * heavy, 0.04, 0.3 * heavy), 'dark', 0, 0.14, 0); // cummerbund
      for (const s of [-1, 1]) B.add(this.hips, G.box(0.07, 0.1, 0.08), 'gear', s * 0.16, 0.0, -0.06);
      B.add(this.hips, G.box(0.06, 0.14, 0.09), 'dark', 0.19, -0.04, 0.03); // holster
    }
    if (outfit === 'heavy') {
      for (const s of [-1, 1]) B.add(this.chest, G.box(0.17, 0.08, 0.24), 'gear', s * 0.24, 0.53, 0, 0, 0, s * -0.3); // pauldrons
      B.add(this.chest, G.box(0.42, 0.16, 0.06), 'gear', 0, 0.12, -0.16);
    }
    if (outfit === 'sniper') {
      for (let k = 0; k < 8; k++) B.add(this.chest, G.box(0.12, 0.2, 0.03), 'hat', (k % 4 - 1.5) * 0.11, 0.2 + Math.floor(k / 4) * 0.2, 0.17, 0.2, 0, (k % 3 - 1) * 0.3); // ghillie strips
    }
    if (outfit === 'officer') {
      B.add(this.chest, G.box(0.42, 0.5, 0.06), 'vest', 0, 0.28, -0.12); // coat front
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) B.add(this.chest, G.sph(0.014, 6, 4), 'gear', s * 0.07, 0.42 - k * 0.1, -0.155);
      B.add(this.chest, G.box(0.05, 0.62, 0.3), 'accent', 0.08, 0.3, 0, 0, 0, 0.55); // sash
      for (const s of [-1, 1]) B.add(this.chest, G.box(0.13, 0.03, 0.12), 'gear', s * 0.21, 0.565, 0); // epaulettes
      B.add(this.hips, G.cyl(0.18, 0.22, 0.32, 12), 'torso', 0, -0.17, 0, 0, 0, 0, 1, 1, 0.75); // coat tails
    }
    if (outfit === 'boss') B.add(this.hips, G.cyl(0.19, 0.24, 0.5, 12), 'torso', 0, -0.24, 0, 0, 0, 0, 1, 1, 0.78); // overcoat skirt
    if (outfit === 'agent' || outfit === 'boss') {
      B.add(this.chest, G.box(0.13, 0.26, 0.02), 'shirt', 0, 0.42, -0.135, -0.1);
      B.add(this.chest, G.box(0.04, 0.22, 0.015), 'dark', 0, 0.41, -0.146, -0.1);
      for (const s of [-1, 1]) B.add(this.chest, G.box(0.09, 0.3, 0.02), 'vest', s * 0.085, 0.4, -0.14, -0.1, 0, s * 0.25); // lapels
      B.add(this.hips, G.cyl(0.17, 0.19, 0.18, 12), 'torso', 0, -0.08, 0, 0, 0, 0, 1, 1, 0.75);
    }
    if (outfit === 'zoktay') {
      // black velvet halter top: plunging V front, halter straps, peplum flare at the waist
      B.add(this.chest, G.box(0.1, 0.17, 0.02), 'skin', 0, 0.44, -0.128, -0.12);
      for (const s of [-1, 1]) B.add(this.chest, G.box(0.03, 0.2, 0.02), 'torso', s * 0.055, 0.46, -0.132, -0.12, 0, s * -0.3);
      B.add(this.chest, G.cyl(0.08, 0.08, 0.025, 10), 'torso', 0, 0.56, 0); // halter neck band
      B.add(this.chest, G.cyl(0.17, 0.25, 0.17, 14), 'torso', 0, 0.06, 0, 0, 0, 0, 1, 1, 0.78); // peplum
      // denim shorts
      B.add(this.hips, G.cyl(0.165, 0.17, 0.2, 12), 'denim', 0, -0.04, 0, 0, 0, 0, 1, 1, 0.74);
      // silver bracelet + rings
      B.add(this.lFore, G.cyl(0.05, 0.05, 0.02, 12), 'silver', 0, -0.25, 0);
      B.add(this.lFore, G.box(0.075, 0.012, 0.05), 'silver', 0, -0.33, -0.03);
    }

    // ---- head
    const H = this.head;
    B.add(H, G.cyl(0.05, 0.058, 0.11, 8), 'skin', 0, 0.03, 0);
    B.add(H, G.sph(0.112, 14, 10), 'skin', 0, 0.18, 0, 0, 0, 0, 0.92, 1.08, 1.0);
    const fem = this.female;
    if (fem) B.add(H, G.sph(0.07, 10, 8), 'skin', 0, 0.115, -0.03, 0, 0, 0, 0.95, 0.75, 1.0);   // soft chin
    else B.add(H, G.box(0.14, 0.07, 0.12), 'skin', 0, 0.1, -0.025);                 // jaw
    B.add(H, G.box(fem ? 0.022 : 0.028, fem ? 0.04 : 0.05, fem ? 0.03 : 0.04), 'skin', 0, 0.163, -0.112, 0.25); // nose
    for (const s of [-1, 1]) {
      B.add(H, G.sph(0.028, 6, 5), 'skin', s * 0.105, 0.17, 0, 0, 0, 0, 0.5, 1, 0.75); // ears
      if (fem) {
        // almond eyes: white + dark iris, so the face reads at a distance
        B.add(H, G.sph(0.021, 8, 6), 'silver', s * 0.042, 0.192, -0.092, 0, 0, 0, 1.2, 0.75, 0.55);
        B.add(H, G.sph(0.012, 8, 6), 'eye', s * 0.042, 0.191, -0.103, 0, 0, 0, 1, 1, 0.5);
      } else B.add(H, G.sph(0.015, 6, 5), 'eye', s * 0.04, 0.19, -0.098);
      B.add(H, G.box(0.045, 0.012, 0.015), 'hair', s * 0.042, fem ? 0.222 : 0.215, -0.1, 0, 0, s * -0.12); // brows
    }
    if (!fem) B.add(H, G.box(0.05, 0.01, 0.01), 'dark', 0, 0.125, -0.112); // mouth
    // hair
    B.add(H, new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), 'hair', 0, 0.19, 0.008, 0.25);
    if (this.female) {
      // long straight hair: dark roots melting into electric-blue lengths, curtain bangs, strands over the shoulders
      B.add(H, G.box(0.25, 0.2, 0.07), 'hair', 0, 0.14, 0.1);
      B.add(H, G.box(0.27, 0.34, 0.06), 'hair2', 0, -0.13, 0.12, 0.12);
      B.add(H, G.box(0.24, 0.12, 0.05), 'hair2', 0, -0.33, 0.15, 0.2);
      for (const s of [-1, 1]) {
        B.add(H, G.box(0.05, 0.22, 0.1), 'hair', s * 0.11, 0.14, -0.01);
        B.add(H, G.box(0.055, 0.3, 0.08), 'hair2', s * 0.125, -0.1, -0.03, 0.05, 0, s * -0.08);
        B.add(H, G.box(0.08, 0.035, 0.045), 'hair', s * 0.055, 0.262, -0.098, 0.3, 0, s * -0.4); // curtain bangs, parted high in the middle
        B.add(H, G.box(0.034, 0.007, 0.01), 'eye', s * 0.068, 0.2, -0.094, 0, 0, s * 0.35);   // winged liner
      }
      B.add(H, G.box(0.046, 0.016, 0.02), 'lips', 0, 0.128, -0.104); // lips
      for (const s of [-1, 1]) B.add(H, G.sph(0.012, 6, 4), 'accent', s * 0.108, 0.13, 0); // earrings
    }
    // headgear by role
    if (outfit === 'guard') {
      B.add(H, G.cyl(0.124, 0.124, 0.08, 14), 'hat', 0, 0.3, 0);
      B.add(H, G.box(0.19, 0.018, 0.11), 'hat', 0, 0.27, -0.14, 0.15);
      for (const s of [-1, 1]) B.add(H, G.cyl(0.04, 0.04, 0.03, 10), 'dark', s * 0.12, 0.17, 0, 0, 0, Math.PI / 2); // headset cups
      B.add(H, G.box(0.012, 0.012, 0.09), 'dark', 0.1, 0.13, -0.08, 0, 0.5); // boom mic
    } else if (outfit === 'smg') {
      B.add(H, G.sph(0.122, 14, 10), 'hat', 0, 0.18, 0.004, 0, 0, 0, 0.95, 1.1, 1.02); // balaclava
      B.add(H, G.box(0.13, 0.04, 0.02), 'skin', 0, 0.19, -0.115);
      for (const s of [-1, 1]) B.add(H, G.sph(0.015, 6, 5), 'eye', s * 0.04, 0.19, -0.12);
    } else if (outfit === 'heavy') {
      B.add(H, new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), 'gear', 0, 0.2, 0.005);
      B.add(H, G.cyl(0.15, 0.15, 0.03, 14), 'gear', 0, 0.2, 0);
      B.add(H, G.box(0.18, 0.05, 0.04), 'dark', 0, 0.2, -0.12);   // goggles
      B.add(H, G.box(0.16, 0.08, 0.05), 'dark', 0, 0.11, -0.11);  // respirator
      B.add(H, G.box(0.05, 0.05, 0.04), 'dark', 0, 0.3, -0.13);   // NVG shroud
      for (const s of [-1, 1]) B.add(H, G.cyl(0.022, 0.026, 0.07, 8), 'dark', s * 0.035, 0.3, -0.17, Math.PI / 2); // NVG tubes (flipped up)
      for (const s of [-1, 1]) B.add(H, G.box(0.02, 0.06, 0.12), 'gear', s * 0.145, 0.22, 0); // helmet rails
    } else if (outfit === 'sniper') {
      B.add(H, G.cyl(0.21, 0.21, 0.015, 16), 'hat', 0, 0.26, 0);   // boonie brim
      B.add(H, G.cyl(0.12, 0.125, 0.09, 14), 'hat', 0, 0.3, 0);
    } else if (outfit === 'officer') {
      B.add(H, G.cyl(0.16, 0.125, 0.07, 16), 'hat', 0, 0.33, 0, -0.08);
      B.add(H, G.cyl(0.125, 0.125, 0.04, 16), 'dark', 0, 0.29, 0);
      B.add(H, G.box(0.18, 0.015, 0.09), 'dark', 0, 0.28, -0.13, 0.2);
      B.add(H, G.box(0.04, 0.03, 0.01), 'gear', 0, 0.33, -0.15);
    }

    // ---- arms
    const gloves: Slot = outfit === 'agent' || outfit === 'zoktay' || outfit === 'officer' || outfit === 'stripped' ? 'skin' : 'boots';
    for (const [arm, fore, s] of [[this.lArm, this.lFore, -1], [this.rArm, this.rFore, 1]] as const) {
      arm.position.set(s * 0.25 * f * heavy, 0.49, 0);
      this.chest.add(arm);
      B.add(arm, G.cap(0.056 * heavy * f, 0.2), outfit === 'zoktay' ? 'skin' : 'torso', 0, -0.14, 0);
      if (outfit === 'guard' || outfit === 'smg' || outfit === 'heavy') {
        B.add(arm, G.box(0.07, 0.07, 0.015), 'patch', s * 0.06, -0.08, 0, 0, Math.PI / 2 * s); // shoulder patch
      }
      if (outfit === 'heavy') B.add(arm, G.box(0.13, 0.12, 0.13), 'gear', 0, -0.06, 0);
      arm.add(fore);
      fore.position.y = -0.28;
      B.add(fore, G.cap(0.048 * f, 0.18), outfit === 'stripped' || outfit === 'zoktay' ? 'skin' : 'torso', 0, -0.12, 0);
      if (outfit === 'guard' || outfit === 'smg' || outfit === 'heavy') B.add(fore, G.box(0.1, 0.07, 0.08), 'gear', 0, 0.0, 0.02); // elbow pad
      if (outfit === 'agent') B.add(fore, G.cyl(0.05, 0.05, 0.03, 8), 'shirt', 0, -0.24, 0);
      B.add(fore, G.box(0.075, 0.095, 0.045), gloves, 0, -0.3, -0.005);
      B.add(fore, G.box(0.07, 0.05, 0.05), gloves, 0, -0.355, -0.02, 0.5);
      B.add(fore, G.box(0.02, 0.06, 0.025), gloves, s * -0.04, -0.29, -0.03, 0, 0, s * 0.4);
    }
    // ---- legs
    const female = this.female;
    for (const [leg, shin, s] of [[this.lLeg, this.lShin, -1], [this.rLeg, this.rShin, 1]] as const) {
      leg.position.set(s * 0.095, -0.06, 0);
      this.hips.add(leg);
      B.add(leg, G.cap(0.075 * (female ? 0.85 : 1), 0.28), 'legs', 0, -0.2, 0);
      if (outfit === 'zoktay') B.add(leg, G.cyl(0.08, 0.075, 0.07, 10), 'denim', 0, -0.04, 0); // shorts hem
      if (!female && outfit !== 'agent' && outfit !== 'officer' && outfit !== 'boss') B.add(leg, G.box(0.06, 0.12, 0.09), 'gear', s * 0.075, -0.22, 0); // thigh pocket
      leg.add(shin);
      shin.position.y = -0.43;
      B.add(shin, G.cap(0.058 * (female ? 0.85 : 1), 0.28), 'legs', 0, -0.19, 0);
      if (outfit === 'heavy' || outfit === 'guard' || outfit === 'smg') B.add(shin, G.box(0.11, 0.1, 0.06), 'gear', 0, -0.03, -0.06); // knee pad
      if (female) {
        B.add(shin, G.box(0.085, 0.07, 0.2), 'boots', 0, -0.41, -0.05);
        B.add(shin, G.box(0.03, 0.08, 0.03), 'boots', 0, -0.44, 0.04);
      } else {
        B.add(shin, G.box(0.12, 0.13, 0.25), 'boots', 0, -0.405, -0.04);
        B.add(shin, G.box(0.125, 0.03, 0.26), 'dark', 0, -0.47, -0.04);
      }
    }
    // ---- weapon
    this.buildGun(this.gunKind);
    this.gun.position.set(0, -0.32, -0.06);
    this.rFore.add(this.gun);

    this.meshes = B.build(this.mat, PALETTES[outfit]);
  }

  private buildGun(kind: GunKind): void {
    if (kind === 'none') return;
    this.gun.add(gunMesh(kind, this.gunMat));
  }
  setOutfit(o: Outfit): void {
    for (const m of this.meshes) recolor(m.mesh, m.slots, PALETTES[o]);
    this.gun.visible = false;
    this.outfit = o;
  }

  /** Emissive tint used by the watch sonar to show guards through clutter. */
  setHighlight(on: boolean, color = 0xff3b3b): void {
    this.mat.emissive.setHex(on ? color : 0);
    this.mat.emissiveIntensity = on ? 0.5 : 0;
  }

  /** Muzzle position in world space. */
  muzzle(out = new THREE.Vector3()): THREE.Vector3 {
    const z = this.gunKind === 'none' ? 0 : MUZZLE_Z[this.gunKind];
    return this.gun.localToWorld(out.set(0, 0.035, z));
  }

  animate(dt: number, speed: number, aim: number, pose: 'stand' | 'down' | 'sit' | 'crouch' | 'stagger' | 'carried' | 'shoulder', time: number): void {
    const B = this.body;
    if (pose === 'shoulder') {
      // fireman's carry: face down across the shoulder, legs hanging in front, arms down the back
      this.fallT = 1;
      B.rotation.set(-Math.PI / 2, 0, 0);
      B.position.set(0, 0, 0);
      this.hips.position.y = 0.97;
      this.lLeg.rotation.set(1.0, 0, 0.06); this.rLeg.rotation.set(0.92, 0, -0.06);
      this.lShin.rotation.x = 0.75; this.rShin.rotation.x = 0.65;
      this.lArm.rotation.set(1.5 + Math.sin(time * 3) * 0.05, 0, 0.1); this.rArm.rotation.set(1.45, 0, -0.1);
      this.lFore.rotation.x = -0.2; this.rFore.rotation.x = -0.2;
      this.chest.rotation.set(-0.15, 0, 0);
      this.head.rotation.set(0.5, 0.3, 0);
      return;
    }
    if (pose === 'down' || pose === 'carried') {
      this.fallT = Math.min(1, this.fallT + dt * 2.5);
      const t = this.fallT;
      const ease = t * t * (3 - 2 * t);
      B.rotation.x = -ease * Math.PI / 2;
      B.position.y = 0.12 * ease;
      this.lArm.rotation.set(-0.4 * ease, 0, -1.2 * ease);
      this.rArm.rotation.set(-0.4 * ease, 0, 1.2 * ease);
      this.lFore.rotation.x = 0; this.rFore.rotation.x = 0;
      this.lLeg.rotation.x = 0.1 * ease; this.rLeg.rotation.x = -0.1 * ease;
      this.lShin.rotation.x = 0.2 * ease; this.rShin.rotation.x = 0;
      this.head.rotation.set(0, 0.6 * ease, 0);
      if (pose === 'carried') { this.lArm.rotation.set(-Math.PI * 0.9, 0, 0); this.rArm.rotation.set(-Math.PI * 0.9, 0, 0); }
      return;
    }
    this.fallT = 0;
    B.rotation.set(0, 0, 0);
    B.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    this.chest.rotation.set(0, 0, 0);
    if (pose === 'sit') {
      this.hips.position.y = 0.55;
      // the rig faces −Z: +x rotation swings a limb forward, −x bends a knee back
      this.lLeg.rotation.x = Math.PI / 2; this.rLeg.rotation.x = Math.PI / 2;
      this.lShin.rotation.x = -Math.PI / 2; this.rShin.rotation.x = -Math.PI / 2;
      this.lArm.rotation.set(-0.5, 0, 0.25); this.rArm.rotation.set(-0.5, 0, -0.25);   // wrists tied behind the chair
      this.lFore.rotation.x = 0.6; this.rFore.rotation.x = 0.6;
      this.head.rotation.x = -0.2 + Math.sin(time * 0.7) * 0.05;
      this.orientGun(0, 1.2);
      return;
    }
    const crouch = pose === 'crouch' ? 1 : 0;
    this.hips.position.y = 0.97 - crouch * 0.35;
    this.walkPhase += dt * speed * (crouch ? 3.2 : 2.6);
    const amp = Math.min(1, speed / 3) * 0.7;
    const sw = Math.sin(this.walkPhase) * amp;
    this.lLeg.rotation.x = sw + crouch * 0.9;
    this.rLeg.rotation.x = -sw + crouch * 0.9;
    this.lShin.rotation.x = -(Math.max(0, -Math.cos(this.walkPhase)) * amp * 1.2 + crouch * 1.4);
    this.rShin.rotation.x = -(Math.max(0, Math.cos(this.walkPhase)) * amp * 1.2 + crouch * 1.4);
    this.chest.rotation.x = -crouch * 0.35 + aim * 0.05;
    this.chest.rotation.y = sw * 0.12 * (1 - aim);
    this.hips.position.y += Math.abs(Math.cos(this.walkPhase)) * amp * 0.04;
    const breathe = Math.sin(time * 1.8) * 0.02;
    if (pose === 'stagger') { this.chest.rotation.z = Math.sin(time * 9) * 0.25; this.head.rotation.x = 0.5; }
    const twoHand = this.gunKind !== 'pistol' && this.gunKind !== 'none';
    const relaxL = -sw * 0.6, relaxR = sw * 0.6;
    if (twoHand) {
      // low-ready → shouldered rifle (elbows low, forearms level when aiming)
      this.rArm.rotation.set(0.35 + aim * 0.55 + breathe, 0.2 + aim * 0.1, 0.1);
      this.rFore.rotation.x = 0.9 - aim * 0.25;
      this.lArm.rotation.set(0.6 + aim * 0.6 + breathe, -0.75, -0.1);
      this.lFore.rotation.x = 0.75 - aim * 0.4;
      this.orientGun(aim, 0.55);
    } else {
      this.lArm.rotation.set(relaxL * (1 - aim) + aim * 1.25 + breathe, -aim * 0.6, -0.08);
      this.rArm.rotation.set(relaxR * (1 - aim) + aim * 1.45 + (1 - aim) * 0.15 + breathe, aim * 0.15, 0.08);
      this.lFore.rotation.x = 0.25 + aim * 0.5;
      this.rFore.rotation.x = (1 - aim) * 0.45 + aim * 0.12;
      this.orientGun(aim, 0.9);
    }
  }

  private static _q = new THREE.Quaternion();
  private static _e = new THREE.Euler();
  /** Point the weapon straight ahead of the body (pitched down by `lowered` at low ready), whatever the arm pose. */
  private orientGun(aim: number, lowered: number): void {
    if (this.gunKind === 'none') return;
    const q = Humanoid._q.identity();
    for (const o of [this.body, this.hips, this.chest, this.rArm, this.rFore]) q.multiply(o.quaternion);
    const want = new THREE.Quaternion().setFromEuler(Humanoid._e.set(-(1 - aim) * lowered, 0, 0));
    this.gun.quaternion.copy(q.invert().multiply(want));
  }
}
