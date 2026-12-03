import * as THREE from 'three';
import { rand } from './MathUtil';

/**
 * CPU-simulated point-sprite particles (two pools: additive glow & alpha smoke),
 * pooled debris chunks, skid-mark decals and tracer lines.
 */
interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; drag: number; grav: number;
}

const vert = `
attribute float size; attribute vec4 rgba; varying vec4 vC;
void main(){ vC = rgba; vec4 mv = modelViewMatrix * vec4(position,1.0);
 gl_PointSize = size * (600.0 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const frag = `
varying vec4 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c);
 if(d>0.5) discard; float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC.rgb, vC.a * a); }`;

class Pool {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array;
  private geo = new THREE.BufferGeometry();

  constructor(private max: number, blending: THREE.Blending) {
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.siz = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('rgba', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(this.geo, m);
    this.points.frustumCulled = false;
  }

  spawn(p: P): void {
    if (this.ps.length >= this.max) this.ps.shift();
    this.ps.push(p);
  }

  update(dt: number): void {
    let n = 0;
    const alive: P[] = [];
    for (const p of this.ps) {
      p.life += dt;
      if (p.life >= p.max) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      const f = 1 - p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 4] = p.r; this.col[n * 4 + 1] = p.g; this.col[n * 4 + 2] = p.b; this.col[n * 4 + 3] = p.a * Math.min(1, f * 2.5) * Math.min(1, p.life * 12);
      this.siz[n] = p.size;
      n++;
      alive.push(p);
    }
    this.ps = alive;
    this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.rgba as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }
}

export interface SmokeCloud { pos: THREE.Vector3; radius: number; life: number; }

export class Particles {
  private glow = new Pool(2500, THREE.AdditiveBlending);
  private smoke = new Pool(1800, THREE.NormalBlending);
  readonly smokeClouds: SmokeCloud[] = [];
  private debris: { m: THREE.Mesh; v: THREE.Vector3; av: THREE.Vector3; life: number }[] = [];
  private debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  private skids: THREE.InstancedMesh;
  private skidIdx = 0;
  private tracers: { line: THREE.Line; life: number }[] = [];
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
  private flash: THREE.PointLight;
  private flashLife = 0;
  private dummy = new THREE.Object3D();

  constructor(private scene: THREE.Scene) {
    scene.add(this.glow.points, this.smoke.points);
    this.skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.32, 0.9),
      new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 600);
    this.skids.frustumCulled = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < 600; i++) this.skids.setMatrixAt(i, this.dummy.matrix);
    scene.add(this.skids);
    this.flash = new THREE.PointLight(0xff8a3a, 0, 40, 1.5);
    scene.add(this.flash);
  }

  private base(x: number, y: number, z: number): P {
    return { x, y, z, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1, grow: 0, r: 1, g: 1, b: 1, a: 1, drag: 1, grav: 0 };
  }

  sparks(pos: THREE.Vector3, n = 8, color = 0xffc070, speed = 6): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const p = this.base(pos.x, pos.y, pos.z);
      p.vx = rand(-1, 1) * speed; p.vy = rand(0, 1) * speed; p.vz = rand(-1, 1) * speed;
      p.max = rand(0.2, 0.5); p.size = rand(0.05, 0.12); p.r = c.r; p.g = c.g; p.b = c.b; p.grav = 14; p.drag = 2;
      this.glow.spawn(p);
    }
  }

  puff(pos: THREE.Vector3, n = 6, color = 0x777777, size = 0.5, speed = 1.2, life = 1.2): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const p = this.base(pos.x + rand(-0.2, 0.2), pos.y, pos.z + rand(-0.2, 0.2));
      p.vx = rand(-1, 1) * speed; p.vy = rand(0.2, 1) * speed; p.vz = rand(-1, 1) * speed;
      p.max = life * rand(0.7, 1.3); p.size = size * rand(0.7, 1.2); p.grow = size; p.r = c.r; p.g = c.g; p.b = c.b; p.a = 0.5; p.drag = 1.5;
      this.smoke.spawn(p);
    }
  }

  muzzle(pos: THREE.Vector3, color = 0xffb050, size = 0.5): void {
    const c = new THREE.Color(color);
    const p = this.base(pos.x, pos.y, pos.z);
    p.max = 0.06; p.size = size; p.r = c.r; p.g = c.g; p.b = c.b;
    this.glow.spawn(p);
  }

  /** Afterburner / missile exhaust. */
  flame(pos: THREE.Vector3, vel: THREE.Vector3, color: number, size: number, life = 0.25): void {
    const c = new THREE.Color(color);
    const p = this.base(pos.x + rand(-0.05, 0.05), pos.y + rand(-0.05, 0.05), pos.z + rand(-0.05, 0.05));
    p.vx = vel.x + rand(-0.6, 0.6); p.vy = vel.y + rand(-0.3, 0.6); p.vz = vel.z + rand(-0.6, 0.6);
    p.max = life * rand(0.7, 1.2); p.size = size; p.grow = -size * 1.5; p.r = c.r; p.g = c.g; p.b = c.b; p.drag = 3;
    this.glow.spawn(p);
  }

  explosion(pos: THREE.Vector3, scale = 1): void {
    for (let i = 0; i < 40 * scale; i++) {
      const p = this.base(pos.x, pos.y, pos.z);
      const s = 9 * scale;
      p.vx = rand(-1, 1) * s; p.vy = rand(-0.2, 1) * s; p.vz = rand(-1, 1) * s;
      p.max = rand(0.4, 0.9); p.size = rand(1, 2.5) * scale; p.grow = 2 * scale;
      const hot = Math.random();
      p.r = 1; p.g = 0.4 + hot * 0.5; p.b = 0.1 + hot * 0.2; p.drag = 4;
      this.glow.spawn(p);
    }
    this.puff(pos, 18 * scale, 0x222222, 2 * scale, 3 * scale, 2.5);
    this.sparks(pos, 30 * scale, 0xffaa50, 14 * scale);
    this.flash.position.copy(pos).y += 1.5;
    this.flash.intensity = 120 * scale;
    this.flashLife = 0.35;
  }

  /** Dense tactical smoke: also registers an LOS-blocking sphere. */
  smokeScreen(pos: THREE.Vector3, vel: THREE.Vector3): void {
    for (let i = 0; i < 14; i++) {
      const p = this.base(pos.x + rand(-1, 1), pos.y + rand(0, 1), pos.z + rand(-1, 1));
      p.vx = vel.x * 0.3 + rand(-3, 3); p.vy = rand(0.3, 1.5); p.vz = vel.z * 0.3 + rand(-3, 3);
      p.max = rand(7, 10); p.size = rand(3, 5); p.grow = 1.6; const k = rand(0.55, 0.75);
      p.r = k; p.g = k; p.b = k + 0.03; p.a = 0.7; p.drag = 1.2;
      this.smoke.spawn(p);
    }
    this.smokeClouds.push({ pos: pos.clone(), radius: 6, life: 9 });
  }

  /** Does the segment a->b pass through active smoke? */
  smokeBlocks(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (const s of this.smokeClouds) {
      const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
      const len2 = abx * abx + aby * aby + abz * abz;
      let t = len2 > 0 ? ((s.pos.x - a.x) * abx + (s.pos.y - a.y) * aby + (s.pos.z - a.z) * abz) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const dx = a.x + abx * t - s.pos.x, dy = a.y + aby * t - s.pos.y, dz = a.z + abz * t - s.pos.z;
      if (dx * dx + dy * dy + dz * dz < s.radius * s.radius) return true;
    }
    return false;
  }

  debrisBurst(pos: THREE.Vector3, n: number, color: number, size = 0.4, speed = 8): void {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, m);
      mesh.scale.set(size * rand(0.4, 1.4), size * rand(0.2, 0.8), size * rand(0.4, 1.4));
      mesh.position.copy(pos).add(new THREE.Vector3(rand(-1, 1), rand(0, 1), rand(-1, 1)));
      this.scene.add(mesh);
      this.debris.push({ m: mesh, v: new THREE.Vector3(rand(-1, 1) * speed, rand(0.4, 1.2) * speed, rand(-1, 1) * speed), av: new THREE.Vector3(rand(-8, 8), rand(-8, 8), rand(-8, 8)), life: rand(2, 3.5) });
    }
    while (this.debris.length > 160) { const d = this.debris.shift()!; this.scene.remove(d.m); }
  }

  skid(x: number, y: number, z: number, yaw: number, alpha = 1): void {
    this.dummy.position.set(x, y + 0.03, z);
    this.dummy.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    this.dummy.scale.set(1, 0.8 + alpha * 0.4, 1);
    this.dummy.updateMatrix();
    this.skids.setMatrixAt(this.skidIdx, this.dummy.matrix);
    this.skidIdx = (this.skidIdx + 1) % 600;
    this.skids.instanceMatrix.needsUpdate = true;
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3, color = 0xffd080): void {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const mtl = color === 0xffd080 ? this.tracerMat : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(g, mtl);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.06 });
  }

  update(dt: number): void {
    this.glow.update(dt);
    this.smoke.update(dt);
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const s = this.smokeClouds[i];
      s.life -= dt; s.radius = Math.min(9, s.radius + dt * 0.8);
      if (s.life <= 0) this.smokeClouds.splice(i, 1);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.v.y -= 18 * dt;
      d.m.position.addScaledVector(d.v, dt);
      if (d.m.position.y < 0.1 && d.m.position.y > -2) { d.m.position.y = 0.1; d.v.multiplyScalar(0.5); d.v.y = Math.abs(d.v.y) * 0.3; d.av.multiplyScalar(0.6); }
      d.m.rotation.x += d.av.x * dt; d.m.rotation.y += d.av.y * dt; d.m.rotation.z += d.av.z * dt;
      if (d.life <= 0) { this.scene.remove(d.m); this.debris.splice(i, 1); }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) { this.scene.remove(t.line); t.line.geometry.dispose(); this.tracers.splice(i, 1); }
    }
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.flash.intensity = Math.max(0, this.flash.intensity * Math.exp(-dt * 9));
      if (this.flashLife <= 0) this.flash.intensity = 0;
    }
  }
}
