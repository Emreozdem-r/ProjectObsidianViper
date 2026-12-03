import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DiveWatch } from './Watch';
import { damp, clamp } from '../engine/MathUtil';
import { gunMesh, MUZZLE_Z, SIGHT_Y, SUPPORT, type LongGun } from '../world/GunModels';

const _e = new THREE.Euler();
const _ew = new THREE.Euler(0.25, -Math.PI / 2, -Math.PI / 2, 'YXZ');
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _v = new THREE.Vector3(), _h = new THREE.Vector3();

export type WeaponId = 'pistol' | 'tranq' | 'gadget' | 'unarmed' | LongGun;
export const LONG_GUNS: LongGun[] = ['rifle', 'smg', 'shotgun', 'sniper'];
export const isLongGun = (w: WeaponId): w is LongGun => (LONG_GUNS as string[]).includes(w);

const skin = new THREE.MeshStandardMaterial({ color: 0xb4846a, roughness: 0.68, metalness: 0, envMapIntensity: 0.5 });
const shirt = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.75 });
const silver = new THREE.MeshStandardMaterial({ color: 0xd8dce2, metalness: 1, roughness: 0.25 });
const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4, envMapIntensity: 1.6 });
gunMat.color.setScalar(1.9); // lift the near-black vertex colours a little for the close-up view

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
}
function cyl(r: number, l: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 16, r2 = r): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, l, seg), m);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}
function capsule(r: number, l: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 3, 8), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(Math.PI / 2 + rx, ry, 0, 'YXZ');
  return mesh;
}

/**
 * A forearm + hand built along -Z (pointing away from the camera): tapered suit sleeve with a fold,
 * shirt cuff and cufflink, palm, knuckles, two-segment fingers curled round a grip and a thumb.
 * `mirror` makes a left hand (geometry lives in an inner mirrored group so rotations stay intuitive).
 */
/** Relaxed left hand: low and forward, back of the hand up, fingers loosely curled; the watch sits on the wrist. */
const REST_POS = [-0.16, -0.17, -0.37] as const;
/** Left arm parked below the frame when it has nothing to do (hip fire, sprint, fists). */
const HIDE_POS = [-0.2, -0.46, -0.26] as const;
const SUIT_SLEEVE = 0x141518;
const PARKA_SLEEVE = 0xdde2e8;
const linen = new THREE.MeshStandardMaterial({ color: 0xe9e2d0, roughness: 0.92 });
const REST_ROT = new THREE.Euler(-0.04, 0.02, 0.14);

function makeArm(sleeve: THREE.Material, mirror: boolean, curl = 1.35): THREE.Group {
  const outer = new THREE.Group();
  const g = new THREE.Group();
  if (mirror) g.scale.x = -1;
  outer.add(g);
  const sl = cyl(0.046, 0.36, sleeve, 0, 0, 0.19, 14, 0.038); sl.name = 'sleeve'; g.add(sl);    // tapered sleeve
  const fold = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.006, 6, 16), sleeve);
  fold.position.z = 0.07; fold.name = 'fold'; g.add(fold);
  const cuff = cyl(0.0375, 0.032, shirt, 0, 0, 0.003, 14); cuff.name = 'cuff'; g.add(cuff);    // shirt cuff
  const link = box(0.008, 0.012, 0.012, silver, 0.038, 0, 0.004); link.name = 'cufflink'; g.add(link);
  // short linen sleeve ending above the elbow (casual outfit only)
  const short = cyl(0.056, 0.09, linen, 0, 0, 0.4, 14, 0.052); short.name = 'short'; short.visible = false; g.add(short);
  g.add(cyl(0.031, 0.04, skin, 0, 0, -0.02, 12));                    // wrist
  g.add(box(0.074, 0.032, 0.08, skin, 0, 0, -0.065));                // palm
  g.add(box(0.07, 0.014, 0.012, skin, 0, 0.012, -0.102));            // knuckle ridge
  for (let i = 0; i < 4; i++) {
    const x = -0.027 + i * 0.018, len = i === 0 ? 0.03 : i === 3 ? 0.026 : 0.034;
    g.add(capsule(0.0085, len, skin, x, -0.002, -0.118, -0.25));                // proximal
    g.add(capsule(0.0078, len * 0.75, skin, x, -0.004 - 0.018 * curl / 1.35, -0.124 - 0.013 * Math.cos(curl), -curl)); // distal
  }
  g.add(capsule(0.0095, 0.03, skin, 0.04, 0.004, -0.07, 0.1, -0.6));            // thumb base
  g.add(capsule(0.0085, 0.022, skin, 0.047, 0.012, -0.1, 0.2, -0.2));           // thumb tip
  return outer;
}

function makePistol(): THREE.Group {
  const g = new THREE.Group();
  const blued = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.9, roughness: 0.3 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 0.75 });
  const supp = new THREE.MeshStandardMaterial({ color: 0x0d0e10, metalness: 0.6, roughness: 0.45 });
  g.add(box(0.03, 0.03, 0.16, blued, 0, 0.03, -0.06));               // slide
  for (let i = 0; i < 7; i++) g.add(box(0.031, 0.022, 0.0025, supp, 0, 0.032, 0.006 + i * 0.0055 - 0.015)); // serrations
  g.add(box(0.002, 0.012, 0.03, supp, 0.0155, 0.035, -0.05));        // ejection port
  g.add(box(0.026, 0.02, 0.13, blued, 0, 0.008, -0.05));             // frame
  const gr = box(0.029, 0.09, 0.04, grip, 0, -0.035, 0.0, 0.25); g.add(gr);
  g.add(box(0.03, 0.006, 0.044, blued, 0, -0.08, 0.012, 0.25));      // magazine base
  g.add(box(0.006, 0.004, 0.035, blued, 0, -0.012, -0.03));          // trigger guard bottom
  g.add(box(0.004, 0.018, 0.004, silver, 0, -0.004, -0.018, 0.3));   // trigger
  g.add(box(0.01, 0.014, 0.01, blued, 0, 0.046, 0.022, -0.4));       // hammer
  g.add(cyl(0.015, 0.14, supp, 0, 0.03, -0.21, 18));                 // suppressor
  for (let i = 0; i < 3; i++) g.add(cyl(0.0155, 0.004, blued, 0, 0.03, -0.16 - i * 0.045, 18));
  g.add(box(0.004, 0.009, 0.006, new THREE.MeshBasicMaterial({ color: 0xd8ff60 }), 0, 0.049, -0.13)); // lume front sight
  for (const s of [-1, 1]) g.add(box(0.005, 0.011, 0.006, blued, s * 0.0065, 0.05, 0.012)); // rear notch posts
  return g;
}

function makeTranq(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x2c3a2f, metalness: 0.4, roughness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111312, metalness: 0.7, roughness: 0.4 });
  g.add(box(0.036, 0.045, 0.2, body, 0, 0.03, -0.08));
  g.add(box(0.038, 0.01, 0.18, dark, 0, 0.056, -0.08));
  g.add(cyl(0.01, 0.16, dark, 0, 0.035, -0.25));
  g.add(cyl(0.014, 0.02, dark, 0, 0.035, -0.33));
  const can = cyl(0.016, 0.08, new THREE.MeshStandardMaterial({ color: 0x3cff9a, emissive: 0x0f6a3a, transparent: true, opacity: 0.8 }), 0, 0.068, -0.06);
  g.add(can);
  g.add(cyl(0.017, 0.006, dark, 0, 0.068, -0.02)); g.add(cyl(0.017, 0.006, dark, 0, 0.068, -0.1));
  const gr = box(0.03, 0.09, 0.045, dark, 0, -0.035, 0.0, 0.25); g.add(gr);
  g.add(box(0.004, 0.012, 0.006, new THREE.MeshBasicMaterial({ color: 0x3cff9a }), 0, 0.058, -0.17)); // front post
  for (const s of [-1, 1]) g.add(box(0.005, 0.012, 0.006, dark, s * 0.008, 0.058, 0.0)); // rear posts
  return g;
}

function makeGadget(): THREE.Group {
  const g = new THREE.Group();
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.003, 20),
    new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.25 }));
  coin.rotation.z = Math.PI / 2; coin.position.set(0.01, 0.025, -0.1);
  coin.name = 'coin';
  g.add(coin);
  const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 20),
    new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.8, roughness: 0.3 }));
  puck.position.set(-0.01, -0.01, -0.06);
  g.add(puck);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x33d6ff }));
  ring.rotation.x = Math.PI / 2; ring.position.set(-0.01, 0.001, -0.06);
  ring.name = 'empRing';
  g.add(ring);
  return g;
}

function makeLong(kind: LongGun): THREE.Group {
  const g = new THREE.Group();
  g.add(gunMesh(kind, gunMat));
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
  if (kind === 'rifle') { const d = new THREE.Mesh(new THREE.SphereGeometry(0.0012, 6, 4), dotMat); d.position.set(0, SIGHT_Y.rifle, -0.134); g.add(d); }
  if (kind === 'smg') { const d = new THREE.Mesh(new THREE.SphereGeometry(0.0012, 6, 4), dotMat); d.position.set(0, SIGHT_Y.smg, -0.081); g.add(d); }
  return g;
}

/**
 * First-person viewmodel rendered in its own scene (no wall clipping).
 * Right hand carries the active weapon, left wrist carries the dive watch – visible in the
 * low-ready pose, raised with T for sonar, and on the support hand of long guns.
 */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private root = new THREE.Group();
  private rightArm: THREE.Group;
  private leftArm: THREE.Group;
  private weaponMount = new THREE.Group();
  private weapons: Record<WeaponId, THREE.Group>;
  readonly watch = new DiveWatch();
  private sleeveMat = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.82 });
  private muzzle: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  current: WeaponId = 'pistol';
  private switchT = 1;
  private pending: WeaponId | null = null;
  private kick = 0;
  private swayX = 0; private swayY = 0;
  private bob = 0;
  private watchT = 0;
  private punchT = 0;
  private throwT = 0;
  private reloadT = 0;
  visible = true;

  constructor() {
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.scene.add(new THREE.HemisphereLight(0x8899bb, 0x221a14, 1.2));
    const key = new THREE.DirectionalLight(0xffe2c0, 1.5); key.position.set(1, 2, 1);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x40a0ff, 1.0); rim.position.set(-2, 0.5, -1);
    this.scene.add(rim);

    this.rightArm = makeArm(this.sleeveMat, false);
    this.rightArm.add(this.weaponMount);
    this.weaponMount.position.set(0, 0.01, -0.08);
    this.root.add(this.rightArm);

    this.leftArm = makeArm(this.sleeveMat, true, 0.95);
    this.root.add(this.leftArm);
    // Watch on top of the left wrist, just ahead of the shirt cuff.
    this.watch.group.position.set(0, 0.035, -0.014);
    this.watch.group.rotation.set(-Math.PI / 2, 0, 0);
    this.watch.group.scale.setScalar(1.1);
    this.leftArm.add(this.watch.group);

    this.weapons = {
      pistol: makePistol(), tranq: makeTranq(), gadget: makeGadget(), unarmed: new THREE.Group(),
      rifle: makeLong('rifle'), smg: makeLong('smg'), shotgun: makeLong('shotgun'), sniper: makeLong('sniper'),
    };
    for (const k of Object.keys(this.weapons) as WeaponId[]) {
      this.weapons[k].visible = k === this.current;
      this.weaponMount.add(this.weapons[k]);
    }
    this.muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, toneMapped: false }));
    this.weaponMount.add(this.muzzle);
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 2);
    this.weaponMount.add(this.muzzleLight);
    this.placeMuzzle();
  }

  /** Soft studio reflections so steel, glass and the watch read properly. */
  initEnv(renderer: THREE.WebGLRenderer): void {
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pm.dispose();
  }

  private placeMuzzle(): void {
    const w = this.current;
    if (isLongGun(w)) this.muzzle.position.set(0, 0.036, MUZZLE_Z[w] - 0.02);
    else this.muzzle.position.set(0, 0.03, -0.3);
    this.muzzle.scale.setScalar(isLongGun(w) && w !== 'smg' ? 2.2 : 1);
    this.muzzleLight.position.copy(this.muzzle.position);
  }

  private casual = false;

  /** Short-sleeve outfit (sunny operations): bare forearms, no suit cuff – the watch stays. */
  setCasual(on: boolean): void {
    this.casual = on;
    this.applySleeves(on && this.sleeveMat.color.getHex() === SUIT_SLEEVE);
  }

  private applySleeves(bare: boolean): void {
    for (const arm of [this.leftArm, this.rightArm]) {
      arm.traverse((o) => {
        const m = o as THREE.Mesh;
        if (o.name === 'sleeve') m.material = bare ? skin : this.sleeveMat;
        if (o.name === 'fold' || o.name === 'cuff' || o.name === 'cufflink') o.visible = !bare;
        if (o.name === 'short') o.visible = bare;
      });
    }
  }

  private parka = false;

  /** Arctic outfit (snow operation): white padded parka sleeves and dark gloves – the watch stays. */
  setParka(on: boolean): void {
    this.parka = on;
    const glove = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.75 });
    for (const arm of [this.leftArm, this.rightArm]) {
      arm.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (on && m.material === skin && o.name !== 'sleeve') m.material = glove;
        if (o.name === 'cufflink') o.visible = !on;
        if (on && o.name === 'cuff') { m.material = glove; o.scale.set(1.25, 1.25, 1.6); }
        if (o.name === 'sleeve') o.scale.set(on ? 1.18 : 1, on ? 1.18 : 1, 1);
      });
    }
    if (on && this.sleeveMat.color.getHex() === SUIT_SLEEVE) this.sleeveMat.color.setHex(PARKA_SLEEVE);
  }

  /** Disguises show their uniform sleeves; back in the agent's own clothes the outfit returns. */
  setSleeveColor(c: number): void {
    this.sleeveMat.color.setHex(this.parka && c === SUIT_SLEEVE ? PARKA_SLEEVE : c);
    this.applySleeves(this.casual && c === SUIT_SLEEVE);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  equip(w: WeaponId): void {
    if (w === this.current && !this.pending) return;
    this.pending = w;
    this.switchT = 0;
  }

  fire(): void {
    this.kick = isLongGun(this.current) ? (this.current === 'shotgun' || this.current === 'sniper' ? 1.6 : 0.7) : 1;
    if (this.current !== 'tranq' && this.current !== 'gadget' && this.current !== 'unarmed') {
      (this.muzzle.material as THREE.MeshBasicMaterial).opacity = this.current === 'pistol' || this.current === 'smg' ? 0.8 : 1;
      this.muzzleLight.intensity = this.current === 'pistol' || this.current === 'smg' ? 1.5 : 4;
    }
  }
  punch(): void { this.punchT = 1; }
  throwItem(): void { this.throwT = 1; }
  reload(): void { this.reloadT = 1; }

  update(dt: number, s: {
    moving: number; sprint: boolean; crouch: boolean; mdx: number; mdy: number; watch: boolean; time: number; grounded: boolean;
    ads?: number; lean?: number; scoped?: boolean;
  }): void {
    const ads = this.pending ? 0 : (s.ads ?? 0);
    const lean = s.lean ?? 0;
    if (this.pending) {
      this.switchT += dt * 5;
      if (this.switchT >= 0.5 && this.current !== this.pending) {
        this.weapons[this.current].visible = false;
        this.current = this.pending;
        this.weapons[this.current].visible = true;
        this.placeMuzzle();
      }
      if (this.switchT >= 1) { this.switchT = 1; this.pending = null; }
    }
    const lower = this.pending ? Math.sin(this.switchT * Math.PI) : 0;
    const cur = this.current;
    const long = isLongGun(cur);

    this.swayX = damp(this.swayX, clamp(-s.mdx * 0.0006, -0.05, 0.05), 10, dt);
    this.swayY = damp(this.swayY, clamp(s.mdy * 0.0006, -0.05, 0.05), 10, dt);
    if (s.grounded) this.bob += dt * s.moving * (s.sprint ? 13 : 9);
    const bobAmt = s.moving * (s.sprint ? 0.022 : 0.011) * (1 - ads * 0.8);
    const bx = Math.sin(this.bob) * bobAmt;
    const by = -Math.abs(Math.cos(this.bob)) * bobAmt;
    const breathe = Math.sin(s.time * 1.6) * 0.003;

    this.kick = damp(this.kick, 0, long ? 11 : 14, dt);
    this.punchT = Math.max(0, this.punchT - dt * 4);
    this.throwT = Math.max(0, this.throwT - dt * 3);
    this.reloadT = Math.max(0, this.reloadT - dt * (long ? 0.6 : 1.1));
    this.watchT = damp(this.watchT, s.watch ? 1 : 0, 10, dt);
    const mm = this.muzzle.material as THREE.MeshBasicMaterial;
    mm.opacity = Math.max(0, mm.opacity - dt * 20);
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 40);

    const sprintTilt = s.sprint ? 1 : 0;
    const unarmed = cur === 'unarmed' || cur === 'gadget';
    const punch = Math.sin(this.punchT * Math.PI);
    const thr = Math.sin(this.throwT * Math.PI);
    const rel = Math.sin(this.reloadT * Math.PI);

    // ---- right arm (firing hand)
    const r = this.rightArm;
    const sightY = 0.047 + (long ? SIGHT_Y[cur] : cur === 'tranq' ? 0.061 : 0.053);
    const q = 1 - ads;
    const hipX = long ? 0.15 : 0.165, hipY = long ? -0.175 : -0.165, hipZ = long ? -0.33 : -0.36;
    const kickZ = this.kick * (long ? 0.06 : 0.05) * (1 - ads * 0.5);
    r.position.set(
      (hipX + bx + this.swayX - punch * 0.08) * q,
      (hipY + by + this.swayY + breathe - lower * 0.25 - sprintTilt * 0.04 + thr * 0.08 - rel * 0.06) * q + (-sightY + by * 0.15 + breathe * 0.3) * ads,
      (hipZ - punch * 0.22 - thr * 0.1) * q - 0.24 * ads + kickZ,
    );
    r.rotation.set(
      (0.04 + this.kick * (long ? 0.12 : 0.25) + sprintTilt * 0.4 - thr * 0.6 + rel * 0.5) * q + (0.5 + this.kick * 0.08) * ads,
      (0.06 + sprintTilt * (long ? 0.7 : 0.5)) * q,
      (-rel * 0.6 - (long ? sprintTilt * 0.5 : 0)) * q,
    );
    this.weaponMount.rotation.set(-0.5 * ads, 0, 0);
    this.root.rotation.z = -lean * 0.06;
    this.root.visible = this.visible && !s.scoped;

    // ---- left arm: low-ready (watch on show), support grip, or wrist raised to read the watch
    const l = this.leftArm;
    const w = this.watchT;
    let tx: number, ty: number, tz: number;
    let pose: THREE.Euler;
    const twoHand = long || ((cur === 'pistol' || cur === 'tranq') && ads > 0.05);
    if (twoHand) {
      // put the left palm on the gun's support point
      r.updateMatrix(); this.weaponMount.updateMatrix();
      const sp = SUPPORT[long ? cur : 'pistol'];
      _v.set(sp[0] - (long ? 0 : 0.03), sp[1] - (long ? 0 : 0.02), sp[2] + (long ? 0 : 0.012)).applyMatrix4(this.weaponMount.matrix).applyMatrix4(r.matrix);
      pose = long
        ? _e.set(0.55 + sprintTilt * 0.2 + this.kick * 0.1, -0.85 - sprintTilt * 0.3, 0.7 + sprintTilt * 0.2)
        : _e.set(0.05 + 0.45 * ads, -0.35, 0.5);
      _qa.setFromEuler(pose);
      _h.set(0, -0.01, -0.065).applyQuaternion(_qa);            // palm centre in arm space
      tx = _v.x - _h.x; ty = _v.y - _h.y - 0.012; tz = _v.z - _h.z;
      if (!long) { // blend from low-ready into the two-hand pistol grip
        const k = clamp(ads * 1.6, 0, 1);
        tx = HIDE_POS[0] + (tx - HIDE_POS[0]) * k; ty = HIDE_POS[1] + (ty - HIDE_POS[1]) * k; tz = HIDE_POS[2] + (tz - HIDE_POS[2]) * k;
        _qb.setFromEuler(REST_ROT);
        _qa.slerpQuaternions(_qb, _qa.clone(), k);
      }
    } else {
      void REST_POS;
      tx = HIDE_POS[0]; ty = HIDE_POS[1]; tz = HIDE_POS[2];
      tx += bx + this.swayX; ty += by + this.swayY + breathe - sprintTilt * 0.05 - lower * 0.1;
      tz += this.kick * 0.03;
      _qa.setFromEuler(_e.set(REST_ROT.x + sprintTilt * 0.3 - punch * 0.3, REST_ROT.y, REST_ROT.z));
    }
    l.position.set(tx + (0.02 - tx) * w, ty + (-0.075 - ty) * w, tz + (-0.27 - tz) * w);
    _qb.setFromEuler(_ew);
    l.quaternion.copy(_qa).slerp(_qb, w);
    // only on screen while aiming (support hand), holding a long gun, or reading the watch
    l.visible = long || (twoHand && ads > 0.08) || w > 0.03;

    // gadget idle animation
    const ring = this.weapons.gadget.getObjectByName('empRing');
    if (ring) ring.rotation.z += dt * 3;
    const coin = this.weapons.gadget.getObjectByName('coin');
    if (coin) { coin.visible = this.throwT < 0.3; coin.rotation.x = s.time * 2; }
  }
}
