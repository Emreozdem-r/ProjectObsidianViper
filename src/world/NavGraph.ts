import * as THREE from 'three';
import type { CollisionWorld } from '../engine/Physics';

/**
 * Waypoint graph for guard navigation. Nodes are auto-generated on a grid wherever a
 * character fits, plus hand-placed doorway/stair nodes; edges are created when a fat
 * line-of-sight test passes. A* finds paths.
 */
export class NavGraph {
  nodes: THREE.Vector3[] = [];
  edges: number[][] = [];
  private buckets = new Map<string, number[]>();
  private readonly B = 10;

  addNode(p: THREE.Vector3): number {
    this.nodes.push(p.clone());
    this.edges.push([]);
    const i = this.nodes.length - 1;
    const k = this.bkey(p.x, p.z);
    let arr = this.buckets.get(k); if (!arr) { arr = []; this.buckets.set(k, arr); }
    arr.push(i);
    return i;
  }

  private bkey(x: number, z: number): string { return `${Math.floor(x / this.B)},${Math.floor(z / this.B)}`; }

  link(a: number, b: number): void {
    if (a === b || this.edges[a].includes(b)) return;
    this.edges[a].push(b); this.edges[b].push(a);
  }

  /** Nodes near a point (within ~one bucket ring). */
  near(x: number, z: number, ring = 1): number[] {
    const bx = Math.floor(x / this.B), bz = Math.floor(z / this.B);
    const out: number[] = [];
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      const arr = this.buckets.get(`${bx + i},${bz + j}`);
      if (arr) out.push(...arr);
    }
    return out;
  }

  /** Fat LOS between two floor points (ignores doors so guards path through them). */
  static walkable(world: CollisionWorld, a: THREE.Vector3, b: THREE.Vector3): boolean {
    if (Math.abs(a.y - b.y) > 0.6) return false;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return true;
    const nx = -dz / len * 0.38, nz = dx / len * 0.38;
    for (const [ox, oz] of [[0, 0], [nx, nz], [-nx, -nz]]) {
      for (const h of [0.7, 1.5]) {
        const hit = world.raycast(a.x + ox, a.y + h, a.z + oz, dx / len, 0, dz / len, len, 'any');
        if (hit && hit.collider.tag !== 'door') return false;
      }
    }
    // no holes along the way
    const steps = Math.ceil(len / 1.5);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const g = world.groundHeight(a.x + dx * t, a.z + dz * t, a.y + 0.6);
      if (g < a.y - 0.7) return false;
    }
    return true;
  }

  autoLink(world: CollisionWorld, maxDist: number): void {
    for (let i = 0; i < this.nodes.length; i++) {
      const a = this.nodes[i];
      for (const j of this.near(a.x, a.z, 1)) {
        if (j <= i) continue;
        const b = this.nodes[j];
        if (a.distanceTo(b) > maxDist) continue;
        if (NavGraph.walkable(world, a, b)) this.link(i, j);
      }
    }
  }

  nearest(world: CollisionWorld, p: THREE.Vector3, requireLOS = true): number {
    let best = -1, bd = Infinity;
    for (let ring = 1; ring <= 3 && best < 0; ring++) {
      for (const i of this.near(p.x, p.z, ring)) {
        const n = this.nodes[i];
        if (Math.abs(n.y - p.y) > 2.5) continue;
        const d = n.distanceToSquared(p);
        if (d >= bd) continue;
        if (requireLOS && !NavGraph.walkable(world, p, n) && d > 1) continue;
        bd = d; best = i;
      }
    }
    if (best < 0 && requireLOS) return this.nearest(world, p, false);
    return best;
  }

  /** A* – returns list of points (excluding start, including goal). */
  path(world: CollisionWorld, from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    if (NavGraph.walkable(world, from, to) && from.distanceTo(to) < 25) return [to.clone()];
    const s = this.nearest(world, from), g = this.nearest(world, to);
    if (s < 0 || g < 0) return [to.clone()];
    const open = new Set<number>([s]);
    const came = new Map<number, number>();
    const gs = new Map<number, number>([[s, 0]]);
    const fs = new Map<number, number>([[s, this.nodes[s].distanceTo(this.nodes[g])]]);
    let iter = 0;
    while (open.size && iter++ < 4000) {
      let cur = -1, cf = Infinity;
      for (const n of open) { const f = fs.get(n) ?? Infinity; if (f < cf) { cf = f; cur = n; } }
      if (cur === g) break;
      open.delete(cur);
      for (const nb of this.edges[cur]) {
        const t = (gs.get(cur) ?? Infinity) + this.nodes[cur].distanceTo(this.nodes[nb]);
        if (t < (gs.get(nb) ?? Infinity)) {
          came.set(nb, cur); gs.set(nb, t);
          fs.set(nb, t + this.nodes[nb].distanceTo(this.nodes[g]));
          open.add(nb);
        }
      }
    }
    if (!came.has(g) && s !== g) return [to.clone()];
    const out: THREE.Vector3[] = [to.clone()];
    let c = g;
    while (c !== s) { out.push(this.nodes[c].clone()); const p = came.get(c); if (p === undefined) break; c = p; }
    out.push(this.nodes[s].clone());
    out.reverse();
    // smooth: drop nodes we can skip
    const sm: THREE.Vector3[] = [];
    let anchor = from;
    for (let i = 0; i < out.length; i++) {
      const next = out[i + 1];
      if (next && NavGraph.walkable(world, anchor, next) && anchor.distanceTo(next) < 20) continue;
      sm.push(out[i]);
      anchor = out[i];
    }
    return sm.length ? sm : [to.clone()];
  }
}
