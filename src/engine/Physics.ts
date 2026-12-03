/**
 * Custom deterministic collision world.
 *
 * Every solid in the level is a yaw-rotated box (OBB on the XZ plane with a Y range).
 * Characters are vertical capsules approximated as circles with a height range, the car is
 * a chain of circles. Floors are boxes too, so the ground height is "the highest box top
 * under you that you can step onto" – this supports bridges over chasms, stairs and the
 * underground vault without a heightfield.
 */
export type ColliderTag =
  | 'static' | 'ground' | 'door' | 'destructible' | 'glass' | 'container' | 'vehicle' | 'gate';

export interface Collider {
  id: number;
  cx: number; cz: number;   // centre
  hx: number; hz: number;   // half extents (local)
  minY: number; maxY: number;
  cos: number; sin: number; // yaw rotation
  active: boolean;
  tag: ColliderTag;
  blocksVision: boolean;
  blocksBullets: boolean;
  /** Arbitrary owner (destructible, door, container …). */
  ref?: unknown;
  _stamp: number;
}

export interface RayHit {
  t: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  collider: Collider;
}

const CELL = 8;

export class CollisionWorld {
  colliders: Collider[] = [];
  private grid = new Map<number, Collider[]>();
  private nextId = 1;
  private stamp = 1;

  private key(ix: number, iz: number): number {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  add(opts: {
    cx: number; cz: number; hx: number; hz: number; minY: number; maxY: number;
    yaw?: number; tag?: ColliderTag; blocksVision?: boolean; blocksBullets?: boolean; ref?: unknown;
  }): Collider {
    const yaw = opts.yaw ?? 0;
    const c: Collider = {
      id: this.nextId++, cx: opts.cx, cz: opts.cz, hx: opts.hx, hz: opts.hz,
      minY: opts.minY, maxY: opts.maxY, cos: Math.cos(yaw), sin: Math.sin(yaw),
      active: true, tag: opts.tag ?? 'static',
      blocksVision: opts.blocksVision ?? true, blocksBullets: opts.blocksBullets ?? true,
      ref: opts.ref, _stamp: 0,
    };
    this.colliders.push(c);
    this.insert(c);
    return c;
  }

  private bounds(c: Collider): [number, number, number, number] {
    const ex = Math.abs(c.hx * c.cos) + Math.abs(c.hz * c.sin);
    const ez = Math.abs(c.hx * c.sin) + Math.abs(c.hz * c.cos);
    return [c.cx - ex, c.cz - ez, c.cx + ex, c.cz + ez];
  }

  private insert(c: Collider): void {
    const [x0, z0, x1, z1] = this.bounds(c);
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const k = this.key(ix, iz);
        let arr = this.grid.get(k);
        if (!arr) { arr = []; this.grid.set(k, arr); }
        arr.push(c);
      }
    }
  }

  remove(c: Collider): void {
    c.active = false;
  }

  /** Move a dynamic collider (rarely used: doors / gates). */
  move(c: Collider, cx: number, cz: number, yaw: number): void {
    const [x0, z0, x1, z1] = this.bounds(c);
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const arr = this.grid.get(this.key(ix, iz));
        if (arr) { const i = arr.indexOf(c); if (i >= 0) arr.splice(i, 1); }
      }
    }
    c.cx = cx; c.cz = cz; c.cos = Math.cos(yaw); c.sin = Math.sin(yaw);
    this.insert(c);
  }

  /** Collect active colliders overlapping an XZ rectangle (deduplicated). */
  query(x0: number, z0: number, x1: number, z1: number, out: Collider[] = []): Collider[] {
    out.length = 0;
    const s = ++this.stamp;
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const arr = this.grid.get(this.key(ix, iz));
        if (!arr) continue;
        for (const c of arr) {
          if (!c.active || c._stamp === s) continue;
          c._stamp = s;
          out.push(c);
        }
      }
    }
    return out;
  }

  private tmp: Collider[] = [];

  /** Signed penetration of a circle vs an OBB on XZ. Returns push vector or null. */
  static circlePush(c: Collider, px: number, pz: number, r: number): [number, number] | null {
    const dx = px - c.cx, dz = pz - c.cz;
    // to local
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    const qx = Math.max(-c.hx, Math.min(c.hx, lx));
    const qz = Math.max(-c.hz, Math.min(c.hz, lz));
    let ox = lx - qx, oz = lz - qz;
    const d2 = ox * ox + oz * oz;
    let pushLx: number, pushLz: number;
    if (d2 > 1e-9) {
      if (d2 >= r * r) return null;
      const d = Math.sqrt(d2);
      const pen = r - d;
      pushLx = (ox / d) * pen; pushLz = (oz / d) * pen;
    } else {
      // centre inside the box: push out along the smallest axis
      const px1 = c.hx - lx, px2 = lx + c.hx, pz1 = c.hz - lz, pz2 = lz + c.hz;
      const m = Math.min(px1, px2, pz1, pz2);
      if (m === px1) { pushLx = px1 + r; pushLz = 0; }
      else if (m === px2) { pushLx = -(px2 + r); pushLz = 0; }
      else if (m === pz1) { pushLx = 0; pushLz = pz1 + r; }
      else { pushLx = 0; pushLz = -(pz2 + r); }
      ox = pushLx; oz = pushLz;
    }
    // back to world (inverse rotation)
    const wx = pushLx * c.cos + pushLz * c.sin;
    const wz = -pushLx * c.sin + pushLz * c.cos;
    return [wx, wz];
  }

  static pointInside(c: Collider, px: number, pz: number, margin = 0): boolean {
    const dx = px - c.cx, dz = pz - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    return Math.abs(lx) <= c.hx + margin && Math.abs(lz) <= c.hz + margin;
  }

  /**
   * Resolve a vertical cylinder against all solids overlapping [y0, y1].
   * Returns the corrected position and the list of colliders touched.
   */
  resolveCircle(px: number, pz: number, r: number, y0: number, y1: number,
    filter?: (c: Collider) => boolean, touched?: Collider[]): [number, number] {
    for (let iter = 0; iter < 3; iter++) {
      const list = this.query(px - r, pz - r, px + r, pz + r, this.tmp);
      let moved = false;
      for (const c of list) {
        if (c.maxY <= y0 || c.minY >= y1) continue;
        if (filter && !filter(c)) continue;
        const p = CollisionWorld.circlePush(c, px, pz, r);
        if (p) {
          px += p[0]; pz += p[1]; moved = true;
          if (touched && !touched.includes(c)) touched.push(c);
        }
      }
      if (!moved) break;
    }
    return [px, pz];
  }

  /** True if a cylinder overlaps any solid (used for stand-up / exit-vehicle checks). */
  overlapsCircle(px: number, pz: number, r: number, y0: number, y1: number): boolean {
    const list = this.query(px - r, pz - r, px + r, pz + r, this.tmp);
    for (const c of list) {
      if (c.maxY <= y0 || c.minY >= y1) continue;
      if (CollisionWorld.circlePush(c, px, pz, r)) return true;
    }
    return false;
  }

  /**
   * Highest walkable surface at (px,pz) whose top is <= maxTop. Samples the centre and
   * 4 points on the radius so characters do not sink at ledges. -Infinity if nothing.
   */
  groundHeight(px: number, pz: number, maxTop: number, r = 0.2): number {
    const list = this.query(px - r, pz - r, px + r, pz + r, this.tmp);
    let best = -Infinity;
    for (const c of list) {
      if (c.maxY > maxTop || c.maxY <= best) continue;
      if (c.tag === 'glass') continue;
      if (CollisionWorld.pointInside(c, px, pz, r * 0.5)) best = c.maxY;
    }
    return best;
  }

  /** Lowest box bottom above `y` at this point (for head bumps). */
  ceilingHeight(px: number, pz: number, y: number, r = 0.25): number {
    const list = this.query(px - r, pz - r, px + r, pz + r, this.tmp);
    let best = Infinity;
    for (const c of list) {
      if (c.minY < y || c.minY >= best) continue;
      if (CollisionWorld.pointInside(c, px, pz, r * 0.5)) best = c.minY;
    }
    return best;
  }

  /**
   * Ray vs every OBB. `mode` chooses which flag to respect.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
    maxDist: number, mode: 'vision' | 'bullet' | 'any' = 'any', ignore?: Collider | null): RayHit | null {
    const ex = ox + dx * maxDist, ez = oz + dz * maxDist;
    const list = this.query(Math.min(ox, ex), Math.min(oz, ez), Math.max(ox, ex), Math.max(oz, ez), this.tmp);
    let best: RayHit | null = null;
    let bestT = maxDist;
    for (const c of list) {
      if (c === ignore) continue;
      if (mode === 'vision' && !c.blocksVision) continue;
      if (mode === 'bullet' && !c.blocksBullets) continue;
      const h = CollisionWorld.rayOBB(c, ox, oy, oz, dx, dy, dz, bestT);
      if (h) { bestT = h.t; best = h; }
    }
    return best;
  }

  static rayOBB(c: Collider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): RayHit | null {
    const rx = ox - c.cx, rz = oz - c.cz;
    const lox = rx * c.cos - rz * c.sin, loz = rx * c.sin + rz * c.cos;
    const ldx = dx * c.cos - dz * c.sin, ldz = dx * c.sin + dz * c.cos;
    const midY = (c.minY + c.maxY) / 2, hy = (c.maxY - c.minY) / 2;
    const loy = oy - midY;
    let tmin = 0, tmax = maxT;
    let axis = -1, sign = 0;
    const o = [lox, loy, loz], d = [ldx, dy, ldz], h = [c.hx, hy, c.hz];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] < -h[i] || o[i] > h[i]) return null;
      } else {
        const inv = 1 / d[i];
        let t1 = (-h[i] - o[i]) * inv, t2 = (h[i] - o[i]) * inv;
        let s = -1;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
        if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    if (axis < 0) {
      // origin inside the box
      return { t: 0, x: ox, y: oy, z: oz, nx: -dx, ny: -dy, nz: -dz, collider: c };
    }
    let lnx = 0, lny = 0, lnz = 0;
    if (axis === 0) lnx = sign; else if (axis === 1) lny = sign; else lnz = sign;
    const nx = lnx * c.cos + lnz * c.sin;
    const nz = -lnx * c.sin + lnz * c.cos;
    return { t: tmin, x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin, nx, ny: lny, nz, collider: c };
  }

  /** Line-of-sight helper between two points. */
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number, mode: 'vision' | 'bullet' | 'any' = 'vision'): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-4) return true;
    return !this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.05, mode);
  }
}

/** Ray vs sphere – returns t or -1. */
export function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  cx: number, cy: number, cz: number, r: number): number {
  const lx = ox - cx, ly = oy - cy, lz = oz - cz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  let t = -b - s;
  if (t < 0) t = -b + s;
  return t < 0 ? -1 : t;
}

/** Ray vs vertical capsule approximated as a cylinder segment. */
export function rayCylinder(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  cx: number, cz: number, y0: number, y1: number, r: number): number {
  const lx = ox - cx, lz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return -1;
  const b = 2 * (lx * dx + lz * dz);
  const c = lx * lx + lz * lz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  let t = (-b - s) / (2 * a);
  if (t < 0) t = (-b + s) / (2 * a);
  if (t < 0) return -1;
  const y = oy + dy * t;
  if (y < y0 || y > y1) return -1;
  return t;
}
