import { fingerprint } from './fingerprint';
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
  if (!(input instanceof Float32Array) || input.length !== n || !input.every(Number.isFinite))
    throw Error('Invalid embedding');
  const norm = Math.sqrt(input.reduce((s, x) => s + x * x, 0));
  return input.map((x) => x / (norm || 1));
}
function order(a: Match, b: Match) {
  return b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
// Maintain the worst retained hit at the root. Scores still examine every
// chunk, and ties within one document retain the earliest offset.
function retain(hits: Match[], hit: Match, limit: number) {
  if (hits.length < limit) {
    let i = hits.length;
    while (i > 0) {
      const parent = (i - 1) >>> 1;
      if (order(hits[parent]!, hit) >= 0) break;
      hits[i] = hits[parent]!;
      i = parent;
    }
    hits[i] = hit;
    return;
  }
  if (order(hit, hits[0]!) >= 0) return;
  let i = 0;
  while (2 * i + 1 < hits.length) {
    let child = 2 * i + 1;
    if (child + 1 < hits.length && order(hits[child]!, hits[child + 1]!) < 0) child++;
    if (order(hit, hits[child]!) >= 0) break;
    hits[i] = hits[child]!;
    i = child;
  }
  hits[i] = hit;
}

export function modelKey(provider: SemanticProvider) {
  if (
    typeof provider.model !== 'string' ||
    !provider.model.trim() ||
    typeof provider.version !== 'string' ||
    !provider.version.trim() ||
    !Number.isInteger(provider.dimensions) ||
    provider.dimensions < 1 ||
    provider.dimensions > 8192
  )
    throw Error('Invalid vector index');
  return JSON.stringify([1, provider.model, provider.version, provider.dimensions]);
}

export class LocalVectors implements VectorIndex {
  private count = 0;
  private rows = new Map<string, Row[]>();
  private epoch = 0;
  readonly version: string;
  constructor(
    private readonly provider: SemanticProvider = localProvider,
    private capacity = 65536,
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw Error('Invalid vector index');
    this.version = modelKey(provider);
  }
  private validate(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (this.version !== modelKey(this.provider)) throw Error('Model changed. Rebuild index');
  }
  private async embed(text: string, signal?: AbortSignal) {
    this.validate(signal);
    const output = await this.provider.embed(text, signal);
    this.validate(signal);
    return unit(output, this.provider.dimensions);
  }
  async update(changes: ReadonlyMap<string, string | null>, signal?: AbortSignal) {
    this.validate(signal);
    const epoch = this.epoch,
      batch = new Map(changes),
      staged = new Map<string, Row[] | null>();
    let count = this.count,
      processed = 0;
    for (const id of batch.keys()) count -= this.rows.get(id)?.length ?? 0;
    for (const [id, body] of batch) {
      if (body === null) {
        staged.set(id, null);
        continue;
      }
      if (body.length > 2097152) throw Error('Document too long');
      const old = this.rows.get(id);
      const previous = old && new Map(old.map((r) => [r.fingerprint, r]));
      const rows: Row[] = [];
      for (const part of chunks(id, body)) {
        if (++count > this.capacity) throw Error('Vector capacity exceeded');
        const cached = previous?.get(part.fingerprint);
        const vector =
          cached?.text === part.text ? cached.vector : await this.embed(part.text, signal);
        rows.push({ ...part, vector });
        if (++processed % 256 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
      staged.set(id, rows);
    }
    this.validate(signal);
    if (epoch !== this.epoch) throw Error('Stale vector update');
    // No await or provider callback in the commit. A rejected batch publishes nothing.
    for (const [id, rows] of staged)
      if (rows) this.rows.set(id, rows);
      else this.rows.delete(id);
    this.count = count;
    this.epoch++;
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
        // Rounding in normalized Float32 components can take a self-dot above one.
        const score = Math.min(1, dot);
        if (score > 0 && (!best || best.score < score)) best = { id, score, offset };
      }
      if (best) retain(hits, best, limit);
    }
    this.validate(signal);
    if (epoch !== this.epoch) throw Error('Stale vector search');
    return hits.sort(order);
  }
  clear() {
    this.epoch++;
    this.rows.clear();
    this.count = 0;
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
