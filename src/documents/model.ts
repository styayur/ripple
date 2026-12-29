import type { Source } from './import';
import type { parseMarkdown } from './markdown';
import type { GraphSnapshot } from '../core/graph-model';
export type Document = Source & {
  fingerprint: string;
  bytes: number;
  mime: string;
  body: string;
} & Omit<ReturnType<typeof parseMarkdown>, 'pieces'>;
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
  affected: string[];
  topologyChanged: boolean;
}
export const emptyCatalog = (): Catalog => ({
  docs: new Map(),
  snapshot: { nodes: [], edges: [], revision: 0, updatedAt: 0 },
  refs: new Map(),
  changed: 0,
  duplicates: 0,
  affected: [],
  topologyChanged: true,
});
