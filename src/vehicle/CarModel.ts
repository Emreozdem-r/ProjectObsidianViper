import * as THREE from 'three';
import { Tex, makeGlowTexture } from '../engine/Textures';
import { Humanoid } from '../ai/Humanoid';

/**
 * "Obsidian Viper" – angular matte-black armored hypercar built from extruded profiles.
 * Front faces -Z. Exposes animated parts (wheels, cannons, pods, turbine).
 */
export class CarModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group(); // pitched/rolled by suspension
  readonly wheels: THREE.Group[] = [];
  readonly steerPivots: THREE.Group[] = [];
  readonly cannons = new THREE.Group();
  readonly pods: THREE.Group[] = [];
  readonly turbineCore: THREE.MeshBasicMaterial;
  readonly headlight: THREE.SpotLight;
  readonly driver = new Humanoid('agent', { armed: false });
  readonly passenger = new Humanoid('zoktay', { female: true, armed: false });
  readonly brakeMat: THREE.MeshBasicMaterial;
  readonly nozzle = new THREE.Vector3(0, 0.72, 2.6);
  underglow!: THREE.Mesh;
  readonly glows: THREE.Sprite[] = [];
  readonly tailGlows: THREE.Sprite[] = [];
  readonly cannonMuzzles = [new THREE.Vector3(-0.45, 1.05, -2.3), new THREE.Vector3(0.45, 1.05, -2.3)];

  constructor() {
    const paint = new THREE.MeshPhysicalMaterial({ color: 0x23262c, roughness: 0.32, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.06, map: Tex.carPaint(), envMapIntensity: 1.4 });
    const armor = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.5, metalness: 0.6, map: Tex.darkMetal() });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1220, roughness: 0.02, metalness: 0.95, transparent: true, opacity: 0.78, clearcoat: 1, envMapIntensity: 2 });
    const W = 2.0;
    const profile = (pts: [number, number][], depth: number, mat: THREE.Material, xOff = 0): THREE.Mesh => {
      const sh = new THREE.Shape();
      sh.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
      g.rotateY(-Math.PI / 2);
      g.translate(depth / 2 + xOff, 0, 0);
      g.computeVertexNormals();
      return new THREE.Mesh(g, mat);
    };
    // main hull (side profile z,y)
    this.body.add(profile([[-2.45, 0.32], [-2.5, 0.5], [-2.25, 0.72], [-0.7, 0.95], [1.9, 1.0], [2.5, 0.88], [2.55, 0.35]], W, paint));
    // canopy
    this.body.add(profile([[-0.7, 0.95], [0.2, 1.38], [1.15, 1.36], [1.95, 1.02]], 1.45, glass));
    // hood vents / spine
    this.body.add(profile([[-2.2, 0.73], [-0.9, 0.93], [-0.9, 1.0], [-2.1, 0.8]], 0.3, armor));
    // side skirts & armored arches
    for (const s of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.25, 3.4), armor);
      skirt.position.set(s * 1.03, 0.35, 0.05); this.body.add(skirt);
      for (const z of [-1.5, 1.55]) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 1.25), armor);
        arch.position.set(s * 0.98, 0.95, z); arch.rotation.z = s * -0.35; this.body.add(arch);
        const archF = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.5), armor);
        archF.position.set(s * 0.98, 0.82, z - 0.72); archF.rotation.x = 0.6; this.body.add(archF);
      }
      // side intake (cyan lit)
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.9), new THREE.MeshBasicMaterial({ color: 0x18c8ff }));
      intake.position.set(s * 1.06, 0.7, 0.6); this.body.add(intake);
    }
    // front splitter, rear diffuser fins, mirrors, roof scoop, cyan underglow
    const carbon = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.4, metalness: 0.5, map: Tex.carPaint() });
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.5), carbon); splitter.position.set(0, 0.2, -2.5); this.body.add(splitter);
    for (let k = -2; k <= 2; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.45), carbon); fin.position.set(k * 0.32, 0.3, 2.45); this.body.add(fin); }
    for (const s of [-1, 1]) {
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.05), carbon); stalk.position.set(s * 0.82, 1.05, -0.55); this.body.add(stalk);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.16), paint); mirror.position.set(s * 0.95, 1.07, -0.55); this.body.add(mirror);
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.5), new THREE.MeshBasicMaterial({ color: 0x050506 })); vent.position.set(s * 1.035, 0.62, 1.2); this.body.add(vent);
    }
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.6), carbon); scoop.position.set(0, 1.42, 0.85); this.body.add(scoop);
    const glowTex = makeGlowTexture();
    const under = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 4.4), new THREE.MeshBasicMaterial({ color: 0x18c8ff, transparent: true, opacity: 0.35, map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
    under.rotation.x = -Math.PI / 2; under.position.y = 0.04; this.root.add(under);
    this.underglow = under;
    for (const s of [-1, 1]) {
      const hg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xcfefff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      hg.position.set(s * 0.62, 0.63, -2.48); hg.scale.setScalar(0.7); this.body.add(hg); this.glows.push(hg);
      const tg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff2030, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      tg.position.set(s * 0.8, 0.9, 2.58); tg.scale.setScalar(0.45); this.body.add(tg); this.tailGlows.push(tg);
    }
    // rear wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 0.45), armor);
    wing.position.set(0, 1.35, 2.25); wing.rotation.x = -0.12; this.body.add(wing);
    for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.3), armor); st.position.set(s * 0.8, 1.13, 2.25); this.body.add(st); }
    // lights
    const head = new THREE.MeshBasicMaterial({ color: 0xdff6ff });
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.05), head);
      hl.position.set(s * 0.6, 0.62, -2.42); hl.rotation.z = s * 0.12; this.body.add(hl);
    }
    this.brakeMat = new THREE.MeshBasicMaterial({ color: 0x880008 });
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.05), this.brakeMat);
    tail.position.set(0, 0.9, 2.53); this.body.add(tail);
    // rear jet turbine
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.5, 20, 1, true), armor);
    ring.rotation.x = Math.PI / 2; ring.position.copy(this.nozzle).z -= 0.15; this.body.add(ring);
    this.turbineCore = new THREE.MeshBasicMaterial({ color: 0xff2a3a });
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.33, 20), this.turbineCore);
    core.position.copy(this.nozzle).z -= 0.05; this.body.add(core);
    for (let i = 0; i < 8; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.02), armor);
      blade.position.copy(this.nozzle).z -= 0.1; blade.rotation.z = (i / 8) * Math.PI; this.body.add(blade);
    }
    // pop-up twin hood autocannons
    for (const s of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.5), armor); base.position.set(s * 0.45, 0, -0.1); this.cannons.add(base);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.9, 8), armor);
      barrel.rotation.x = Math.PI / 2; barrel.position.set(s * 0.45, 0.03, -0.6); this.cannons.add(barrel);
    }
    this.cannons.position.set(0, 0.8, -1.7);
    this.body.add(this.cannons);
    // retractable roof missile pods
    for (const s of [-1, 1]) {
      const pod = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.9), armor); pod.add(box);
      for (let k = 0; k < 4; k++) {
        const tip = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8), new THREE.MeshBasicMaterial({ color: 0xff3a2a }));
        tip.position.set((k % 2 - 0.5) * 0.14, (Math.floor(k / 2) - 0.5) * 0.1, -0.46); tip.rotation.y = Math.PI; pod.add(tip);
      }
      pod.position.set(s * 0.55, 1.2, 0.6);
      this.pods.push(pod);
      this.body.add(pod);
    }
    // occupants
    this.driver.root.position.set(-0.4, 0.05, 0.55);
    this.driver.animate(0, 0, 0, 'sit', 0);
    this.body.add(this.driver.root);
    this.passenger.root.position.set(0.42, 0.05, 0.55);
    this.passenger.animate(0, 0, 0, 'sit', 0);
    this.passenger.root.visible = false;
    this.body.add(this.passenger.root);
    this.driver.root.visible = false;

    this.root.add(this.body);
    // wheels
    const tire = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 });
    const rim = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.9, roughness: 0.3 });
    const hub = new THREE.MeshBasicMaterial({ color: 0x18c8ff });
    for (const [x, z] of [[-0.98, -1.5], [0.98, -1.5], [-0.98, 1.55], [0.98, 1.55]]) {
      const pivot = new THREE.Group(); pivot.position.set(x, 0.42, z);
      const w = new THREE.Group();
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 18), tire); t.rotation.z = Math.PI / 2; w.add(t);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.35, 20), rim); r.rotation.z = Math.PI / 2; w.add(r);
      for (let k = 0; k < 6; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.06), rim); sp.rotation.x = (k / 6) * Math.PI; sp.position.x = Math.sign(x) * 0.18; w.add(sp); }
      for (let k = 0; k < 14; k++) { const tr = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.04, 0.06), tire); const a = (k / 14) * Math.PI * 2; tr.position.set(0, Math.cos(a) * 0.42, Math.sin(a) * 0.42); tr.rotation.x = -a; w.add(tr); }
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.12), new THREE.MeshStandardMaterial({ color: 0xc01020, roughness: 0.4 })); caliper.position.set(x + Math.sign(x) * -0.1, 0.62, z - 0.18); this.root.add(caliper);
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 16), hub); h.rotation.y = Math.PI / 2; h.position.x = Math.sign(x) * 0.19; w.add(h);
      pivot.add(w);
      this.root.add(pivot);
      this.wheels.push(w);
      if (z < 0) this.steerPivots.push(pivot);
    }
    this.headlight = new THREE.SpotLight(0xdff0ff, 0, 70, 0.55, 0.5, 1.2);
    this.headlight.position.set(0, 0.8, -2.4);
    this.headlight.target.position.set(0, 0, -20);
    this.body.add(this.headlight, this.headlight.target);
  }
}
