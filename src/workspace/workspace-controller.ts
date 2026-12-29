import { FilterEngine } from '../core/filter-engine';
import type {
  GraphSnapshot,
  FilterState,
  ViewMode,
  ViewState,
  VisibleGraph,
} from '../core/graph-model';
import { camera2D, VIEW_MODES } from '../core/graph-model';
import { analyzeGraph, seedPositions, hashId } from '../core/graph-algorithms';
import type { GraphEdge } from '../core/types';
export type Coloring = 'community' | 'folder' | 'tag' | 'property' | 'type';
import type { GraphAnalysis } from '../core/graph-algorithms';

/** One snapshot/scoring cache and one selection/filter for every renderer. */
export class WorkspaceController {
  snapshot: GraphSnapshot = { nodes: [], edges: [], revision: 0, updatedAt: 0 };
  analysis: GraphAnalysis = analyzeGraph(this.snapshot);
  private engine = new FilterEngine(this.snapshot);
  filter: FilterState = { query: '', threshold: 50, strategy: 'strict' };
  visible: VisibleGraph = { revision: 0, ids: new Set(), edges: [], scores: [], emptyQuery: true };
  mode: ViewMode = 'frontier';
  readonly selected = new Set<string>();
  readonly colors = new Map<string, string>();
  readonly route = new Set<string>();
  coloring: Coloring = 'community';
  minWeight = 1;
  relation = 'all';
  accepts(edge: GraphEdge) {
    return (
      (edge.weight ?? 1) >= this.minWeight &&
      (this.relation === 'all' ||
        (edge.inference
          ? edge.inference.type === this.relation
          : edge.formats?.some((format) =>
              this.relation === 'explicit' ? format !== 'wiki' : format === this.relation,
            )))
    );
  }
  style(color: Coloring, weight: number, relation: string) {
    this.coloring = color;
    this.minWeight = weight;
    this.relation = relation;
    this.colors.clear();
    if (color !== 'community')
      for (const node of this.snapshot.nodes) {
        const path = node.path ?? node.id;
        const key =
          color === 'folder'
            ? path.slice(0, Math.max(0, path.lastIndexOf('/')))
            : color === 'type'
              ? path.split('.').at(-1)?.toLowerCase()
              : color === 'tag'
                ? node.tags[0]
                : node.metadata[0];
        const palette = [
          '#127c79',
          '#c2653c',
          '#7365ba',
          '#3479bc',
          '#aa5287',
          '#879331',
          '#408b5a',
          '#bd852e',
        ];
        this.colors.set(node.id, palette[hashId(key || '') % palette.length]!);
      }
    this.compute();
    this.emit();
  }
  private incident = new Map<string, GraphEdge[]>();
  connections(id: string): readonly GraphEdge[] {
    return this.incident.get(id) ?? [];
  }
  trace(start: string, end: string): string[] {
    this.route.clear();

    const queue = [start],
      parents = new Map<string, string>([[start, '']]);
    for (let i = 0; i < queue.length && !parents.has(end); i++) {
      const id = queue[i]!;
      for (const next of this.connections(id).map((e) => (e.source === id ? e.target : e.source)))
        if (!parents.has(next)) {
          parents.set(next, id);
          queue.push(next);
        }
    }
    const result: string[] = [];
    if (parents.has(end) && this.visible.ids.has(start))
      for (let id = end; id; id = parents.get(id)!) result.push(id);
    for (const id of result.reverse()) this.route.add(id);
    this.emit();
    return result;
  }
  readonly views = new Map<ViewMode, ViewState>(
    VIEW_MODES.map((mode) => [
      mode,
      {
        mode,
        positions: new Map(),
        camera: camera2D(),
        initialized: false,
        physics: mode === 'frontier',
      },
    ]),
  );
  private readonly listeners = new Set<() => void>();
  private closed = false;
  layoutRevision = 0;
  subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  private emit(): void {
    if (this.closed) throw new Error('Workspace is closed');
    for (const callback of this.listeners) callback();
  }
  update(snapshot: GraphSnapshot, analysis?: GraphAnalysis): void {
    if (this.closed) return;
    if (this.snapshot === snapshot) return;
    this.snapshot = snapshot;
    const stable = analysis && analysis === this.analysis;
    this.analysis = analysis ?? analyzeGraph(snapshot);
    this.engine = new FilterEngine(snapshot, snapshot, this.analysis.adjacency);
    if (
      stable &&
      this.visible.emptyQuery &&
      this.filter.query.trim() === '' &&
      (this.coloring === 'community' || this.coloring === 'folder' || this.coloring === 'type')
    ) {
      // The analysis and every eligible edge, path and ID are unchanged.
      this.visible = { ...this.visible, revision: snapshot.revision };
      this.route.clear();
      this.emit();
      return;
    }
    if (stable) {
      this.style(this.coloring, this.minWeight, this.relation);
      return;
    }

    this.layoutRevision++;
    const ids = this.analysis.adjacency;
    for (const id of this.selected) if (!ids.has(id)) this.selected.delete(id);
    for (const [mode, state] of this.views) {
      for (const id of state.positions.keys()) if (!ids.has(id)) state.positions.delete(id);
      seedPositions(snapshot, mode, this.analysis, state.positions);
    }
    this.style(this.coloring, this.minWeight, this.relation);
  }
  private compute(result = this.engine.filter(this.filter.query, this.filter.threshold)): void {
    this.route.clear();
    this.visible = {
      revision: this.snapshot.revision,
      ids: result.visibleIds,
      edges: this.snapshot.edges.filter(
        (edge) =>
          this.accepts(edge) &&
          result.visibleIds.has(edge.source) &&
          result.visibleIds.has(edge.target),
      ),
      scores: result.scores,
      emptyQuery: result.emptyQuery,
    };
    this.incident.clear();
    const append = (id: string, edge: GraphEdge) => {
      let row = this.incident.get(id);
      if (!row) {
        row = [];
        this.incident.set(id, row);
      }
      row.push(edge);
    };
    for (const edge of this.visible.edges) {
      append(edge.source, edge);
      append(edge.target, edge);
    }
  }
  setFilter(query: string, threshold: number): void {
    // Parse/score before committing state, so invalid input cannot partially apply.
    const result = this.engine.filter(query, threshold);
    this.filter = { query, threshold, strategy: 'strict' };
    this.compute(result);
    this.emit();
  }
  clear(): void {
    this.setFilter('', this.filter.threshold);
  }
  setMode(mode: ViewMode): void {
    if (!VIEW_MODES.includes(mode)) throw new Error('Unknown view mode');
    this.mode = mode;
    this.emit();
  }
  select(id: string | null, additive = false): void {
    this.route.clear();
    if (!additive) this.selected.clear();
    if (id && this.analysis.adjacency.has(id)) {
      if (additive && this.selected.has(id)) this.selected.delete(id);
      else this.selected.add(id);
    }
    this.emit();
  }
  selectCommunity(id: string): void {
    this.route.clear();
    this.selected.clear();
    for (const member of this.analysis.groups.get(this.analysis.communities.get(id) ?? '') ?? [])
      if (this.visible.ids.has(member)) this.selected.add(member);
    this.emit();
  }
  neighbors(id: string): readonly string[] {
    return [...(this.analysis.adjacency.get(id) ?? [])];
  }
  dispose(): void {
    this.closed = true;
    this.listeners.clear();
    this.selected.clear();
    this.incident.clear();
    this.colors.clear();
    this.route.clear();
    for (const state of this.views.values()) state.positions.clear();
  }
}
