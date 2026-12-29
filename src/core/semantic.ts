import { fingerprint } from '../documents/dependencies';
import { hashId } from './graph-algorithms';
import { normalizeText } from './query-parser';

export interface SemanticProvider {
  readonly model: string;
  readonly version: string;
  readonly dimensions: number;
  embed(text: string, signal?: AbortSignal): Promise<Float32Array>;
}
export type Chunk = { id: string; offset: number; text: string; fingerprint: string };
export function chunks(id: string, body: string, size = 1024): Chunk[] {
  if (!Number.isSafeInteger(size) || size < 2 || size > 32768) throw Error('Invalid chunk size');
  const parts: Chunk[] = [];
  for (let i = 0; i < body.length;) {
    let end = Math.min(i + size, body.length);
    if (end < body.length && /[\ud800-\udbff]/.test(body[end - 1]!)) end--;
    const text = body.slice(i, end);
    parts.push({ id, offset: i, text, fingerprint: fingerprint(text) });
    i = end;
  }
  return parts;
}
// Feature hashing for deterministic local retrieval. No learned embeddings.
export function terms(text: string) {
  return (
    normalizeText(text).match(/[\p{Script=Han}]|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu) ?? []
  );
}
export const localProvider: SemanticProvider = {
  model: 'ripple-token-hash',
  version: '1',
  dimensions: 256,
  async embed(text, signal) {
    signal?.throwIfAborted();
    const vector = new Float32Array(256);
    for (const word of terms(text)) {
      const i = hashId(word) % 256;
      vector[i] = vector[i]! + 1;
    }
    return vector;
  },
};
type Row = Chunk & { vector: Float32Array };
export interface Match {
  id: string;
  score: number;
  offset: number;
}
export interface VectorIndex {
  readonly version: string;
  update(changes: ReadonlyMap<string, string | null>, signal?: AbortSignal): Promise<void>;
  search(query: string, limit?: number, signal?: AbortSignal): Promise<Match[]>;
  clear(): void;
}
function unit(input: Float32Array, n: number) {
  if (input.length !== n || !input.every(Number.isFinite)) throw Error('Invalid embedding');
  const norm = Math.sqrt(input.reduce((s, x) => s + x * x, 0));
  return input.map((x) => x / (norm || 1));
}
function order(a: Match, b: Match) {
  return b.score - a.score || a.id.localeCompare(b.id);
}
export class LocalVectors implements VectorIndex {
  private rows = new Map<string, Row[]>();
  private epoch = 0;
  readonly version: string;
  constructor(
    private readonly provider: SemanticProvider = localProvider,
    private capacity = 65536,
  ) {
    if (
      !Number.isInteger(provider.dimensions) ||
      provider.dimensions < 1 ||
      provider.dimensions > 8192 ||
      !Number.isSafeInteger(capacity) ||
      capacity < 1
    )
      throw Error('Invalid vector index');
    this.version = JSON.stringify([1, provider.model, provider.version, provider.dimensions]);
  }
  private async embed(text: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (
      this.version !==
      JSON.stringify([1, this.provider.model, this.provider.version, this.provider.dimensions])
    )
      throw Error('Model changed. Rebuild index');
    const vector = unit(await this.provider.embed(text, signal), this.provider.dimensions);
    signal?.throwIfAborted();
    return vector;
  }
  async update(changes: ReadonlyMap<string, string | null>, signal?: AbortSignal) {
    const epoch = this.epoch,
      staged = new Map(this.rows);
    let count = 0;
    for (const [id, rows] of staged) if (!changes.has(id)) count += rows.length;
    for (const [id, body] of changes) {
      signal?.throwIfAborted();
      if (body === null) {
        staged.delete(id);
        continue;
      }
      if (body.length > 2097152) throw Error('Document too long');
      const old = this.rows.get(id);
      const rows: Row[] = [];
      for (const part of chunks(id, body)) {
        if (++count > this.capacity) throw Error('Vector capacity exceeded');
        const previous = old?.[rows.length];
        const vector =
          previous?.fingerprint === part.fingerprint && previous.text === part.text
            ? previous.vector
            : await this.embed(part.text, signal);
        rows.push({ ...part, vector });
        if (count % 256 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
      staged.set(id, rows);
    }
    signal?.throwIfAborted();
    if (epoch !== this.epoch) throw Error('Stale vector update');
    this.epoch++;
    this.rows = staged;
  }
  async search(query: string, limit = 20, signal?: AbortSignal) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50000 || query.length > 32768)
      throw Error('Invalid search');
    const epoch = this.epoch,
      needle = await this.embed(query, signal);
    const hits: Match[] = [];
    let scanned = 0;
    for (const [id, rows] of this.rows) {
      let best: Match | undefined;
      for (const { offset, vector } of rows) {
        if (++scanned % 1024 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        let dot = 0;
        for (let i = 0; i < needle.length; i++) dot += needle[i]! * vector[i]!;
        if (dot > 0 && (!best || best.score < dot)) best = { id, score: Math.min(1, dot), offset };
      }
      if (best) hits.push(best);
    }
    if (epoch !== this.epoch) throw Error('Stale vector search');
    return hits.sort(order).slice(0, limit);
  }
  clear() {
    this.epoch++;
    this.rows.clear();
  }
}
export function fuse(keyword: readonly Match[], semantic: readonly Match[], weight = 0.3) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1) throw Error('Invalid fusion weight');
  const hits = new Map<string, Match>();
  for (const [rows, factor] of [
    [keyword, 1 - weight],
    [semantic, weight],
  ] as const) {
    if (!factor) continue;
    const seen = new Set<string>();
    for (const hit of rows) {
      if (seen.has(hit.id) || !Number.isFinite(hit.score) || hit.score < 0 || hit.score > 1)
        throw Error('Invalid match');
      seen.add(hit.id);
      hits.set(hit.id, { ...hit, score: (hits.get(hit.id)?.score ?? 0) + hit.score * factor });
    }
  }
  return [...hits.values()].sort(order);
}
