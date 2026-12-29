/** Public host-independent entry point. Other source paths are implementation details. */
export { buildCatalog, checkCatalog, transact, mergeFiles } from './documents/catalog';
export type { Change } from './documents/catalog';
export type { Source } from './documents/import';
export type { Catalog, Document, Resolution } from './documents/model';
export type { DocumentAdapter } from './documents/adapters';
export { AdapterRegistry } from './documents/adapters';
export { parseMarkdown } from './documents/markdown';
export {
  documents,
  readSources,
  sourceCSV,
  graphJSON,
  queryResults,
  diagnostic,
} from './documents/exchange';
export { relations, hybrid } from './documents/relations';
export { analyzeGraph } from './core/graph-algorithms';
export type { GraphAnalysis } from './core/graph-algorithms';
export type { GraphData, GraphNode, GraphEdge, Score, Inference } from './core/types';
export type { GraphSnapshot } from './core/graph-model';
export { FilterEngine } from './core/filter-engine';
export { parseQuery } from './core/query-parser';
export { LocalVectors, localProvider, modelKey, chunks, fuse } from './core/semantic';
export type { SemanticProvider, VectorIndex, Chunk, Match } from './core/semantic';
export { fresh, restore } from './workspace/portable';
export type { Workspace, Settings } from './workspace/portable';
