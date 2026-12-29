import type { Source } from './import';
import type { parseMarkdown } from './markdown';
import type { GraphSnapshot } from '../core/graph-model';
export type Document = Source & Omit<ReturnType<typeof parseMarkdown>, 'pieces'>;
export type Resolution = {
  id?: string;
  anchor?: string;
  issue?: 'missing' | 'ambiguous' | 'anchor' | 'invalid';
};
export interface Catalog {
  docs: Map<string, Document>;
  snapshot: GraphSnapshot;
  refs: Map<string, Resolution[]>;
  changed: number;
  duplicates: number;
}
export const emptyCatalog = (): Catalog => ({
  docs: new Map(),
  snapshot: { nodes: [], edges: [], revision: 0, updatedAt: 0 },
  refs: new Map(),
  changed: 0,
  duplicates: 0,
});
