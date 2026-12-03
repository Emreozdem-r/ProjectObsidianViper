import * as THREE from 'three';

/**
 * The agent's steel dive watch (unbranded): brushed case, blue unidirectional bezel,
 * wave-engraved dial. The dial is a live canvas – it keeps real mission time and, while
 * the wrist is raised (T), turns into a short-range sonar that shows guard positions.
 */
export class DiveWatch {
  readonly group = new THREE.Group();
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private bezelTex: THREE.CanvasTexture;
  private lastDraw = -1;

  constructor() {
    this.canvas.width = this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.bezelTex = this.makeBezel();

    const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 1, roughness: 0.28 });
    const steelDark = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 1, roughness: 0.4 });

    // case
    const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.011, 40), steel);
    caseMesh.rotation.x = Math.PI / 2;
    this.group.add(caseMesh);
    // bezel ring with blue insert
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.0215, 0.0215, 0.004, 40, 1, true),
      new THREE.MeshStandardMaterial({ map: this.bezelTex, metalness: 0.6, roughness: 0.3 }));
    bezel.rotation.x = Math.PI / 2; bezel.position.z = 0.006;
    this.group.add(bezel);
    const bezelTop = new THREE.Mesh(new THREE.RingGeometry(0.0168, 0.0215, 48),
      new THREE.MeshStandardMaterial({ map: this.bezelTex, metalness: 0.5, roughness: 0.25 }));
    bezelTop.position.z = 0.0081;
    this.group.add(bezelTop);
    // dial
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.0168, 40),
      new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    dial.position.z = 0.0062;
    this.group.add(dial);
    // crystal
    const crystal = new THREE.Mesh(new THREE.CircleGeometry(0.0168, 40),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0, metalness: 0, clearcoat: 1 }));
    crystal.position.z = 0.0075;
    this.group.add(crystal);
    // crown + helium valve
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.004, 12), steelDark);
    crown.rotation.z = Math.PI / 2; crown.position.set(0.0232, 0, 0);
    this.group.add(crown);
    const valve = crown.clone(); valve.position.set(-0.0225, 0.012, 0); valve.scale.set(0.8, 0.8, 0.8);
    this.group.add(valve);
    // lugs + steel bracelet links wrapping the wrist
    for (const s of [-1, 1]) {
      for (const lx of [-0.011, 0.011]) {
        const lug = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.009, 0.006), steel);
        lug.position.set(lx, s * 0.022, -0.001);
        this.group.add(lug);
      }
    }
    const linkGeo = new THREE.BoxGeometry(0.022, 0.0075, 0.004);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const link = new THREE.Mesh(linkGeo, i % 2 ? steel : steelDark);
      // wrap around the wrist (wrist axis = local X, radius ~0.031)
      const R = 0.031;
      link.rotation.x = a;
      link.position.set(0, Math.sin(a) * R, -0.03 + Math.cos(a) * R);
      if (Math.cos(a) > 0.85) continue; // gap under the case
      this.group.add(link);
    }
    this.draw(0, [], false);
  }

  private makeBezel(): THREE.CanvasTexture {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0d2a6b'; ctx.fillRect(0, 0, 256, 256);
    ctx.translate(128, 128);
    for (let i = 0; i < 60; i++) {
      ctx.save(); ctx.rotate((i / 60) * Math.PI * 2);
      ctx.fillStyle = '#e8eef8';
      if (i === 0) { ctx.beginPath(); ctx.moveTo(-7, -126); ctx.lineTo(7, -126); ctx.lineTo(0, -110); ctx.fill(); }
      else if (i % 10 === 0) { ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(i), 0, -110); }
      else if (i < 15 || i % 5 === 0) ctx.fillRect(-1, -126, 2, 10);
      ctx.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /**
   * @param seconds mission clock
   * @param blips guard positions relative to player in metres (x right, y forward)
   * @param sonar draw the sonar overlay
   */
  draw(seconds: number, blips: { x: number; y: number; hostile: boolean }[], sonar: boolean): void {
    const ctx = this.ctx;
    const key = sonar ? Math.floor(seconds * 20) : Math.floor(seconds);
    if (key === this.lastDraw) return;
    this.lastDraw = key;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // wave-engraved blue dial
    const g = ctx.createRadialGradient(128, 110, 10, 128, 128, 140);
    g.addColorStop(0, '#2c5fb8'); g.addColorStop(1, '#0a2050');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(160,200,255,0.18)'; ctx.lineWidth = 3;
    for (let y = -40; y < 300; y += 14) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 8) ctx.lineTo(x, y + x * 0.35 + Math.sin(x * 0.07) * 5);
      ctx.stroke();
    }
    ctx.translate(128, 128);
    if (sonar) {
      ctx.fillStyle = 'rgba(0,20,10,0.75)'; ctx.beginPath(); ctx.arc(0, 0, 124, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(60,255,160,0.5)'; ctx.lineWidth = 2;
      for (const r of [40, 80, 120]) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); }
      const sweep = (seconds * 3) % (Math.PI * 2);
      ctx.fillStyle = 'rgba(60,255,160,0.25)';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 124, sweep - 0.6 - Math.PI / 2, sweep - Math.PI / 2); ctx.fill();
      for (const b of blips) {
        const s = 120 / 40; // 40 m range
        const x = b.x * s, y = -b.y * s;
        if (x * x + y * y > 120 * 120) continue;
        ctx.fillStyle = b.hostile ? '#ff3b3b' : '#ffe14a';
        ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
      }
      ctx.fillStyle = '#3cffa0'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.fill();
    } else {
      // indices with lume
      for (let i = 0; i < 12; i++) {
        ctx.save(); ctx.rotate((i / 12) * Math.PI * 2);
        ctx.fillStyle = '#f2f5fa';
        if (i === 0) ctx.fillRect(-9, -118, 18, 26);
        else if (i % 3 === 0) ctx.fillRect(-6, -118, 12, 26);
        else { ctx.beginPath(); ctx.arc(0, -108, 8, 0, 7); ctx.fill(); }
        ctx.restore();
      }
      ctx.fillStyle = '#dfe6f2'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('AUTOMATIC', 0, -48);
      ctx.font = '11px sans-serif'; ctx.fillStyle = '#ff6a3d';
      ctx.fillText('DIVER  300m', 0, 58);
      const t = new Date();
      const h = (t.getHours() % 12) + t.getMinutes() / 60;
      const m = t.getMinutes() + t.getSeconds() / 60;
      const sec = t.getSeconds();
      const hand = (ang: number, len: number, w: number, col: string) => {
        ctx.save(); ctx.rotate(ang); ctx.fillStyle = col;
        ctx.fillRect(-w / 2, -len, w, len + 14); ctx.restore();
      };
      hand((h / 12) * Math.PI * 2, 62, 10, '#e9eef6');
      hand((m / 60) * Math.PI * 2, 96, 7, '#e9eef6');
      hand((sec / 60) * Math.PI * 2, 108, 2, '#ff5a2a');
      ctx.fillStyle = '#c0c6cf'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
    }
    this.tex.needsUpdate = true;
  }
}
