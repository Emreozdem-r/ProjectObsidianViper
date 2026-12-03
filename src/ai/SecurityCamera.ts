import * as THREE from 'three';
import type { Game } from '../engine/Game';
import type { CameraSpec } from '../world/LevelBuilder';
import { clamp } from '../engine/MathUtil';

const RANGE = 17;
const HALF_ANGLE = (26 * Math.PI) / 180;

/** Sweeping CCTV camera with a visible vision cone. Shootable (PPK) and EMP-able. */
export class SecurityCamera {
  readonly group = new THREE.Group();
  private head = new THREE.Group();
  private cone: THREE.Mesh;
  private coneMat: THREE.ShaderMaterial;
  private lens: THREE.MeshBasicMaterial;
  readonly pos: THREE.Vector3;
  yaw: number;
  suspicion = 0;
  destroyed = false;
  disabledT = 0;
  private t = Math.random() * 10;
  private cooldown = 0;
  private trackT = 0;

  constructor(private game: Game, readonly spec: CameraSpec) {
    this.pos = spec.pos.clone();
    this.yaw = spec.yaw;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.7, roughness: 0.4 });
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, 0.1), dark);
    bracket.position.y = 0.15;
    this.group.add(bracket);
    this.group.add(this.head);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.5), new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.5 }));
    body.position.z = -0.1;
    this.head.add(body);
    this.lens = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), this.lens);
    lens.position.z = -0.36;
    lens.rotation.y = Math.PI;
    this.head.add(lens);
    // vision cone (apex at lens, opening along -Z)
    const g = new THREE.ConeGeometry(Math.tan(HALF_ANGLE) * RANGE, RANGE, 24, 1, true);
    g.translate(0, -RANGE / 2, 0);
    g.rotateX(Math.PI / 2); // opening now points along -Z (camera forward)
    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uOp: { value: 0.12 } },
      vertexShader: `varying float vD; void main(){ vD = clamp(-position.z / ${RANGE.toFixed(1)}, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOp; varying float vD; void main(){ gl_FragColor = vec4(uColor, uOp * (1.0 - vD) * (1.0 - vD)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.cone = new THREE.Mesh(g, this.coneMat);
    this.cone.position.z = -0.36;
    this.head.add(this.cone);
    this.group.position.copy(this.pos);
    game.scene.add(this.group);
    this.head.rotation.order = 'YXZ';
  }

  lensPos(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.pos.x, this.pos.y, this.pos.z);
  }

  dir(out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.spec.pitch;
    return out.set(-Math.sin(this.yaw) * Math.cos(p), Math.sin(p), -Math.cos(this.yaw) * Math.cos(p));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cone.visible = false;
    this.lens.color.setHex(0x111111);
    this.head.rotation.x = -0.9;
    this.game.particles.sparks(this.pos, 20, 0x9fdfff, 5);
    this.game.sound.glassBreak(this.pos);
    this.game.stats.camerasDisabled++;
  }

  emp(): void {
    if (this.destroyed) return;
    if (this.disabledT <= 0) this.game.stats.camerasDisabled++;
    this.disabledT = 20;
    this.game.particles.sparks(this.pos, 10, 0x40c0ff, 3);
  }

  update(dt: number): void {
    const g = this.game;
    if (this.destroyed) return;
    if (this.disabledT > 0) {
      this.disabledT -= dt;
      this.cone.visible = false;
      this.lens.color.setHex(Math.sin(g.time * 20) > 0 ? 0x2040ff : 0x000000);
      this.suspicion = 0;
      return;
    }
    this.cone.visible = true;
    this.cooldown -= dt;
    const P = g.playerInfo;
    let sees = false;
    const lp = this.lensPos(_a);
    const d = lp.distanceTo(P.chest);
    if (P.active && d < RANGE && !P.inCar) {
      _b.subVectors(P.chest, lp).divideScalar(d);
      const ang = Math.acos(clamp(_b.dot(this.dir(_c)), -1, 1));
      if (ang < HALF_ANGLE && g.world.lineClear(lp.x, lp.y, lp.z, P.chest.x, P.chest.y, P.chest.z, 'vision')) sees = true;
    }
    const illegal = sees && (g.guards.lockdown || !P.allowed || P.dragging || P.visibleCrime);
    if (illegal) {
      this.trackT = 2;
      const v = P.stance * (0.4 + 0.6 * P.light) * clamp(1.3 - d / RANGE, 0.3, 1);
      this.suspicion = Math.min(1, this.suspicion + dt * 0.9 * v * (P.dragging || P.visibleCrime ? 4 : 1));
      if (this.suspicion >= 1 && this.cooldown <= 0) {
        this.cooldown = 8;
        g.guards.onCameraAlert(this, P.feet);
      }
    } else {
      this.suspicion = Math.max(0, this.suspicion - dt * 0.25);
    }
    // sweep or track
    this.t += dt;
    if (this.trackT > 0 && sees) {
      this.trackT -= dt;
      const ty = Math.atan2(-(P.chest.x - this.pos.x), -(P.chest.z - this.pos.z));
      this.yaw += Math.atan2(Math.sin(ty - this.yaw), Math.cos(ty - this.yaw)) * Math.min(1, dt * 3);
    } else {
      const target = this.spec.yaw + Math.sin(this.t * 0.45) * this.spec.sweep;
      this.yaw += Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw)) * Math.min(1, dt * 2);
    }
    this.head.rotation.set(this.spec.pitch, this.yaw, 0);
    const s = this.suspicion;
    const col = this.coneMat.uniforms.uColor.value as THREE.Color;
    if (s >= 0.99) col.setHex(0xff2020); else if (s > 0.05) col.setRGB(1, 1 - s * 0.6, 0.3 * (1 - s)); else col.setHex(0xffffff);
    this.coneMat.uniforms.uOp.value = 0.1 + s * 0.25;
    this.lens.color.setHex(Math.sin(g.time * 4) > 0 ? 0xff2222 : 0x550000);
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
