import * as THREE from 'three';
import { mulberry32 } from './MathUtil';

/** All textures are painted on canvases at boot – zero external assets. */
type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;

function make(size: number, paint: Painter, seed = 1, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  paint(ctx, size, size, mulberry32(seed));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: () => number, amount: number, alpha: number, light = false) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
    if (light) d[i + 3] = 255 * alpha;
  }
  ctx.putImageData(img, 0, 0);
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, f: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) { t = f(); cache.set(key, t); }
  return t;
}

export const Tex = {
  asphalt: () => cached('asphalt', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#26282b'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, r, 40, 1);
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? '200,200,200' : '10,10,10'},${0.08 + r() * 0.1})`;
      ctx.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    // wet patches
    for (let i = 0; i < 6; i++) {
      const g = ctx.createRadialGradient(r() * w, r() * h, 2, r() * w, r() * h, 40 + r() * 40);
      g.addColorStop(0, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
  }, 11)),

  /** Fresh powder: near-white with faint blue hollows and sparkle. */
  snow: () => cached('snow', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#eef2f8'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = r() * w, y = r() * h, rad = 8 + r() * 34;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
      g.addColorStop(0, `rgba(150,170,205,${0.05 + r() * 0.08})`); g.addColorStop(1, 'rgba(150,170,205,0)');
      ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    noise(ctx, w, h, r, 10, 1);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`; ctx.fillRect(r() * w, r() * h, 1, 1); }
  }, 31)),

  concrete: () => cached('concrete', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#6e6f6c'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, r, 36, 1);
    ctx.strokeStyle = 'rgba(30,30,30,0.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, w, h);
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(20,25,20,${r() * 0.12})`;
      ctx.beginPath(); ctx.arc(r() * w, r() * h, 4 + r() * 18, 0, 7); ctx.fill();
    }
  }, 22)),

  plaster: () => cached('plaster', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#b9ad98'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, r, 18, 1);
    ctx.fillStyle = 'rgba(60,40,30,0.25)'; ctx.fillRect(0, h * 0.86, w, h * 0.14); // skirting
  }, 33)),

  tiles: () => cached('tiles', () => make(256, (ctx, w, h, r) => {
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = (i + j) % 2 ? 30 : 205;
      const k = v + (r() - 0.5) * 12;
      ctx.fillStyle = `rgb(${k},${k},${k - 4})`; ctx.fillRect(i * s, j * s, s, s);
    }
    noise(ctx, w, h, r, 10, 1);
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke(); }
  }, 44)),

  metal: () => cached('metal', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#7d838a'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},255,${r() * 0.06})`;
      ctx.fillRect(0, y, w, 1);
    }
    noise(ctx, w, h, r, 14, 1);
  }, 55)),

  darkMetal: () => cached('darkMetal', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#5c6168'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      ctx.fillStyle = `rgba(255,255,255,${r() * 0.04})`; ctx.fillRect(0, y, w, 1);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = '#2a2c30'; ctx.beginPath(); ctx.arc(12 + (i % 4) * ((w - 24) / 3), i < 4 ? 12 : h - 12, 3, 0, 7); ctx.fill(); }
  }, 66)),

  wood: () => cached('wood', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(${40 + r() * 30},${25 + r() * 20},10,${0.3 + r() * 0.3})`;
      ctx.beginPath(); const y = r() * h; ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 3);
      ctx.stroke();
    }
    ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, w, h);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.stroke();
    noise(ctx, w, h, r, 16, 1);
  }, 77)),

  rock: () => cached('rock', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#3c3f3a'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) {
      const k = 30 + r() * 50;
      ctx.fillStyle = `rgba(${k},${k + 3},${k},0.5)`;
      ctx.beginPath(); ctx.ellipse(r() * w, r() * h, 4 + r() * 22, 3 + r() * 10, r() * 3, 0, 7); ctx.fill();
    }
    noise(ctx, w, h, r, 30, 1);
  }, 88)),

  grass: () => cached('grass', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#1d2a1c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = `rgba(${20 + r() * 30},${40 + r() * 40},${20 + r() * 20},0.7)`;
      ctx.fillRect(r() * w, r() * h, 1, 2 + r() * 4);
    }
  }, 99)),

  carPaint: () => cached('carPaint', () => make(128, (ctx, w, h, r) => {
    ctx.fillStyle = '#101113'; ctx.fillRect(0, 0, w, h);
    // carbon weave
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = ((x + y) / 8) % 2 ? '#16181b' : '#0c0d0f';
      ctx.fillRect(x, y, 8, 8);
    }
    noise(ctx, w, h, r, 6, 1);
  }, 111)),

  crate: () => cached('crate', () => make(256, (ctx, w, h, r) => {
    ctx.fillStyle = '#3d4a3a'; ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, r, 20, 1);
    ctx.strokeStyle = '#1d241c'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = 'rgba(230,200,60,0.75)'; ctx.font = 'bold 34px monospace';
    ctx.fillText('SYN-7', 70, 140);
  }, 122)),

  carpet: () => cached('carpet', () => make(128, (ctx, w, h, r) => {
    ctx.fillStyle = '#4a1416'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(200,160,60,0.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    noise(ctx, w, h, r, 14, 1);
  }, 133)),

  server: () => cached('server', () => make(128, (ctx, w, h, r) => {
    ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, w, h);
    for (let y = 6; y < h; y += 10) {
      ctx.fillStyle = '#1a1f29'; ctx.fillRect(6, y, w - 12, 7);
      for (let x = 10; x < w - 10; x += 6) {
        if (r() < 0.4) { ctx.fillStyle = r() < 0.7 ? '#20e0ff' : '#ff3050'; ctx.fillRect(x, y + 2, 2, 2); }
      }
    }
  }, 144)),
};

/** Night sky: gradient + stars + moon, painted on an equirect-like canvas. */
/** Clear afternoon sky: deep zenith blue to a pale hazy horizon, soft cumulus, bright sun. */
export function makeDaySkyTexture(): THREE.CanvasTexture {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const r = mulberry32(21);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1f5fae'); g.addColorStop(0.3, '#4f8fd2'); g.addColorStop(0.47, '#a9cdea');
  g.addColorStop(0.5, '#dcebf5'); g.addColorStop(0.53, '#9fb8c8'); g.addColorStop(1, '#5d7684');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) {
    const cx = r() * w, cy = h * (0.3 + r() * 0.17);
    for (let k = 0; k < 7; k++) {
      const x = cx + (r() - 0.5) * 140, y = cy + (r() - 0.5) * 22, rad = 24 + r() * 46;
      const gr = ctx.createRadialGradient(x, y, 2, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  // sun, high in the sky
  const sx = w * 0.39, sy = h * 0.17;
  const sg = ctx.createRadialGradient(sx, sy, 6, sx, sy, 230);
  sg.addColorStop(0, 'rgba(255,250,230,1)'); sg.addColorStop(0.08, 'rgba(255,245,215,0.9)'); sg.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = sg; ctx.fillRect(sx - 240, sy - 240, 480, 480);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** Alpine dawn: deep blue zenith, lilac band, a rose-gold horizon with the sun just rising. */
export function makeDawnSkyTexture(): THREE.CanvasTexture {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const r = mulberry32(33);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1a2a55'); g.addColorStop(0.28, '#4a5f9a'); g.addColorStop(0.42, '#9a95c4');
  g.addColorStop(0.48, '#f0b8a8'); g.addColorStop(0.5, '#ffd7b0'); g.addColorStop(0.53, '#c9cfe0'); g.addColorStop(1, '#8a94ad');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) {
    const y = r() * h * 0.22;
    ctx.fillStyle = `rgba(255,255,255,${r() * r() * 0.5})`;
    ctx.fillRect(r() * w, y, 1.5, 1.5);
  }
  // long thin clouds lit pink from below
  for (let i = 0; i < 34; i++) {
    const cx = r() * w, cy = h * (0.3 + r() * 0.15), len = 120 + r() * 260;
    const gr = ctx.createLinearGradient(cx - len, cy, cx + len, cy);
    gr.addColorStop(0, 'rgba(255,190,190,0)'); gr.addColorStop(0.5, `rgba(255,${180 + r() * 40},${180 + r() * 30},${0.25 + r() * 0.25})`); gr.addColorStop(1, 'rgba(255,190,190,0)');
    ctx.fillStyle = gr; ctx.fillRect(cx - len, cy - 4 - r() * 6, len * 2, 6 + r() * 10);
  }
  // the rising sun, low in the east (texture u ≈ 0.75 faces +x)
  const sx = w * 0.72, sy = h * 0.475;
  const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 300);
  sg.addColorStop(0, 'rgba(255,248,225,1)'); sg.addColorStop(0.05, 'rgba(255,225,180,0.95)'); sg.addColorStop(0.3, 'rgba(255,170,130,0.35)'); sg.addColorStop(1, 'rgba(255,160,120,0)');
  ctx.fillStyle = sg; ctx.fillRect(sx - 300, sy - 300, 600, 600);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

export function makeSkyTexture(): THREE.CanvasTexture {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const r = mulberry32(7);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#02030a'); g.addColorStop(0.35, '#070b1c'); g.addColorStop(0.5, '#1a2236');
  g.addColorStop(0.53, '#2a2030'); g.addColorStop(0.6, '#05070d'); g.addColorStop(1, '#020305');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1600; i++) {
    const y = r() * h * 0.48;
    ctx.fillStyle = `rgba(255,255,255,${r() * r() * 0.9})`;
    ctx.fillRect(r() * w, y, r() < 0.05 ? 2 : 1, r() < 0.05 ? 2 : 1);
  }
  // clouds
  for (let i = 0; i < 70; i++) {
    const x = r() * w, y = h * (0.2 + r() * 0.3);
    const gr = ctx.createRadialGradient(x, y, 5, x, y, 80 + r() * 160);
    gr.addColorStop(0, 'rgba(40,45,65,0.35)'); gr.addColorStop(1, 'rgba(40,45,65,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
  }
  // moon
  const mx = w * 0.72, my = h * 0.22;
  const mg = ctx.createRadialGradient(mx, my, 10, mx, my, 120);
  mg.addColorStop(0, 'rgba(220,230,255,0.5)'); mg.addColorStop(1, 'rgba(220,230,255,0)');
  ctx.fillStyle = mg; ctx.fillRect(mx - 130, my - 130, 260, 260);
  ctx.fillStyle = '#e8ecf5'; ctx.beginPath(); ctx.arc(mx, my, 26, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(150,160,180,0.4)'; ctx.beginPath(); ctx.arc(mx - 7, my - 5, 6, 0, 7); ctx.arc(mx + 8, my + 7, 4, 0, 7); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

/** Soft radial sprite used by particles / glows. */
export function makeGlowTexture(): THREE.CanvasTexture {
  return cached('glow', () => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }) as THREE.CanvasTexture;
}

/** Text label texture (signs). */
export function makeLabelTexture(text: string, color = '#ffb000', bg = 'rgba(0,0,0,0)', font = 'bold 48px monospace'): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 128);
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.fillText(text, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function mat(tex: THREE.Texture | null, opts: THREE.MeshStandardMaterialParameters = {}, rx = 1, ry = 1): THREE.MeshStandardMaterial {
  let map: THREE.Texture | null = null;
  if (tex) {
    map = tex.clone();
    map.needsUpdate = true;
    map.repeat.set(rx, ry);
  }
  return new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0.05, ...opts });
}
