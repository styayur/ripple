import type { GraphData, GraphEdge } from './types';
import type { Position, ViewMode } from './graph-model';

export interface GraphAnalysis {
  readonly adjacency: ReadonlyMap<string, ReadonlySet<string>>;
  readonly communities: ReadonlyMap<string, string>;
  readonly groups: ReadonlyMap<string, readonly string[]>;
  readonly bridges: readonly GraphEdge[];
  readonly importance: ReadonlyMap<string, number>;
}
export function analyzeGraph(graph: GraphData): GraphAnalysis {
  const adjacency = new Map<string, Set<string>>();
  const communities = new Map<string, string>();
  for (const { id, path = id } of graph.nodes) {
    adjacency.set(id, new Set());
    communities.set(id, path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : id);
  }
  for (const edge of graph.edges) {
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }
  const ids = [...adjacency.keys()].sort();
  const count = ids.length,
    divisor = Math.max(1, count);
  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));
  const offsets = new Uint32Array(count + 1);
  ids.forEach((id, i) => {
    offsets[i + 1] = offsets[i]! + adjacency.get(id)!.size;
  });
  const neighbors = new Uint32Array(offsets[count]!);
  let cursor = 0;
  for (const id of ids)
    for (const neighbor of adjacency.get(id)!) neighbors[cursor++] = index.get(neighbor)!;
  // Both algorithms traverse exactly the same ordered adjacency. Count labels by
  // integer ID, but keep the original lexical tie-break and in-place propagation.
  const labels = [...new Set(communities.values())].sort();
  const labelIndex = new Map(labels.map((key, i) => [key, i]));
  const groupsByNode = Uint32Array.from(ids, (id) => labelIndex.get(communities.get(id)!)!);
  const counts = new Uint32Array(labels.length);
  for (let pass = 0; pass < 8; pass++) {
    let changes = 0;
    for (let i = 0; i < count; i++) {
      const start = offsets[i]!,
        end = offsets[i + 1]!;
      let best = groupsByNode[i]!,
        highest = 0;
      for (let k = start; k < end; k++) {
        const key = groupsByNode[neighbors[k]!]!;
        const n = counts[key]! + 1;
        counts[key] = n;
        if (n > highest || (n === highest && key < best)) {
          best = key;
          highest = n;
        }
      }
      for (let k = start; k < end; k++) counts[groupsByNode[neighbors[k]!]!] = 0;
      if (groupsByNode[i] !== best) {
        groupsByNode[i] = best;
        changes++;
      }
    }
    if (!changes) break;
  }
  const groups = new Map<string, string[]>();
  for (let i = 0; i < count; i++) {
    const id = ids[i]!,
      key = labels[groupsByNode[i]!]!;
    communities.set(id, key);
    const group = groups.get(key);
    if (group) group.push(id);
    else groups.set(key, [id]);
  }
  let ranks = new Float64Array(count).fill(1 / divisor),
    next = new Float64Array(count);
  for (let pass = 0; pass < 12; pass++) {
    let dangling = 0;
    for (let i = 0; i < count; i++) if (offsets[i] === offsets[i + 1]) dangling += ranks[i]!;
    next.fill((0.15 + 0.85 * dangling) / divisor);
    for (let i = 0; i < count; i++) {
      const start = offsets[i]!,
        end = offsets[i + 1]!;
      const share = (0.85 * ranks[i]!) / Math.max(1, end - start);
      for (let j = start; j < end; j++) {
        const n = neighbors[j]!;
        next[n] = next[n]! + share;
      }
    }
    [ranks, next] = [next, ranks];
  }
  const importance = new Map<string, number>();
  ids.forEach((id, i) => importance.set(id, ranks[i]!));
  return {
    adjacency,
    communities,
    groups,
    bridges: graph.edges.filter(
      (edge) => communities.get(edge.source) !== communities.get(edge.target),
    ),
    importance,
  };
}
export function hashId(id: string): number {
  let value = 2166136261;
  for (let i = 0; i < id.length; i++) value = Math.imul(value ^ id.charCodeAt(i), 16777619);
  return value >>> 0;
}
export function seedPositions(
  graph: GraphData,
  mode: ViewMode,
  analysis: GraphAnalysis,
  result = new Map<string, Position>(),
): Map<string, Position> {
  const groups = mode === 'cluster' ? [...analysis.groups.keys()].sort() : [];
  const groupIndices = new Map(groups.map((key, i) => [key, i]));
  const localIndices = new Map<string, number>();
  const radius = Math.max(130, Math.sqrt(graph.nodes.length) * 24);
  graph.nodes.forEach((node, i) => {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    let x = 0,
      y = 0;
    if (mode === 'frontier') {
      x = Math.cos(angle) * Math.sqrt(i + 1) * 24;
      y = Math.sin(angle) * Math.sqrt(i + 1) * 24;
    }
    let z = 0;
    if (mode === 'dense') {
      const width = Math.ceil(Math.sqrt(graph.nodes.length));
      x = ((i % width) - width / 2) * 22;
      y = (Math.floor(i / width) - width / 2) * 22;
    }
    if (mode === 'cluster') {
      const group = analysis.communities.get(node.id)!;
      const index = groupIndices.get(group)!;
      const local = localIndices.get(group) ?? 0;
      localIndices.set(group, local + 1);
      const groupAngle = index * Math.PI * (3 - Math.sqrt(5));
      const distance = groups.length > 1 ? Math.sqrt(index + 1) * 240 : 0;
      x = Math.cos(groupAngle) * distance + Math.cos(local * 2.4) * Math.sqrt(local + 1) * 22;
      y = Math.sin(groupAngle) * distance + Math.sin(local * 2.4) * Math.sqrt(local + 1) * 22;
    }
    if (mode === 'galaxy') {
      const u = 1 - (2 * (i + 0.5)) / Math.max(1, graph.nodes.length);
      const radial = radius * (0.4 + 0.6 * (hashId(node.id) / 0xffffffff));
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      x = Math.cos(angle) * r * radial;
      y = u * radial;
      z = Math.sin(angle) * r * radial;
    }
    if (!result.has(node.id)) result.set(node.id, { x, y, z, pinned: false });
  });
  return result;
}
export function convexHull(
  points: readonly { x: number; y: number }[],
): readonly { x: number; y: number }[] {
  if (points.length < 3) return points;
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
  ) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (items: typeof sorted) => {
    const hull: typeof sorted = [];
    for (const point of items) {
      while (hull.length >= 2 && cross(hull.at(-2)!, hull.at(-1)!, point) <= 0) hull.pop();
      hull.push(point);
    }
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}
