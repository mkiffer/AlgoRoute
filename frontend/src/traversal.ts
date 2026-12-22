// traversal.ts — geometry shared by the live map animation and the video export.
// Kept free of Leaflet and canvas so both renderers grow and retreat the
// explored nodes in the same way.

import type { Algorithm, Coord } from './types';
import { ALGORITHM_STYLE } from './config';

export interface RetreatAxis {
  algorithm: Algorithm;
  origin:    Coord;
  dest:      Coord;
}

// nearestInWindow returns the closest coord to `target` among the last 300
// entries of `placed`. Using a fixed-size trailing window keeps each search
// O(300) even for large exploration sets, and biases connections towards the
// recent frontier — exactly where organic branching occurs.
export function nearestInWindow(target: Coord, placed: Coord[]): Coord | null {
  if (placed.length === 0) return null;
  const start = Math.max(0, placed.length - 300);
  let best = placed[start]!;
  let bestDist = squaredDist(target, best);
  for (let i = start + 1; i < placed.length; i++) {
    const d = squaredDist(target, placed[i]!);
    if (d < bestDist) { bestDist = d; best = placed[i]!; }
  }
  return best;
}

export function squaredDist(a: Coord, b: Coord): number {
  return (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
}

// retreatDistance selects the algorithm-appropriate distance metric for the
// retreat animation. Dijkstra uses distance from origin (concentric ring
// collapse); A* uses perpendicular distance from the O→D axis (corridor
// collapse from the sides).
export function retreatDistance(coord: Coord, opts: RetreatAxis): number {
  if (ALGORITHM_STYLE[opts.algorithm] === 'dots') {
    // Dot-style algorithms (Dijkstra, Bidirectional): collapse inward from the
    // outer ring toward the origin.
    return squaredDist(coord, opts.origin);
  }
  // Tendril-style algorithms (A*, Greedy): collapse from the sides of the
  // origin→destination corridor.
  return sqDistToSegment(coord, opts.origin, opts.dest);
}

// sqDistToSegment returns the squared distance from point p to the closest
// point on the line segment a→b. Used by the A* retreat to measure how far
// off the search corridor each explored node sits.
function sqDistToSegment(p: Coord, a: Coord, b: Coord): number {
  const dx = b.lat - a.lat;
  const dy = b.lon - a.lon;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return squaredDist(p, a);
  const t = Math.max(0, Math.min(1, ((p.lat - a.lat) * dx + (p.lon - a.lon) * dy) / lenSq));
  const proj: Coord = { lat: a.lat + t * dx, lon: a.lon + t * dy };
  return squaredDist(p, proj);
}
