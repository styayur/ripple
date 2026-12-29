import type { GraphData } from '../core/types';

/** Deterministic preview coordinates depend on the original candidates, never the threshold. */
export function previewPositions(graph: GraphData): ReadonlyMap<string, { x: number; y: number }> {
  return new Map(
    graph.nodes.slice(0, 250).map((node, index) => {
      const angle = index * Math.PI * (3 - Math.sqrt(5));
      const radius = Math.sqrt((index + 0.5) / Math.max(1, Math.min(250, graph.nodes.length)));
      return [
        node.id,
        { x: 320 + Math.cos(angle) * radius * 285, y: 240 + Math.sin(angle) * radius * 205 },
      ];
    }),
  );
}
