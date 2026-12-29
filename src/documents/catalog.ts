import { Buckets, fingerprint } from './dependencies';
import { adapters } from './adapters';
import { slug } from './markdown';
import { limits, validateSources, markdown } from './import';
import type { Progress, Source } from './import';
import type { Reference } from './markdown';
import type { GraphEdge, GraphNode } from '../core/types';
import { normalizeText } from '../core/query-parser';

import { emptyCatalog } from './model';
import type { Catalog, Document, Resolution } from './model';
export { mergeFiles } from './import';
type Multi = Map<string, Set<string>>;
interface Index {
  paths: Map<string, string>;
  names: Multi;
  dependents: Multi;
  keys: Multi;
  incoming: Multi;
  outgoing: Map<string, GraphEdge[]>;
  nodes: Map<string, GraphNode>;
}
// Keep the lookup tables in the owning realm. A structured clone is still a valid cold start.
const cache = new WeakMap<Catalog, Index>();
const encoder = new TextEncoder();
function namesOf(doc?: Document) {
  if (!doc) return new Set<string>();
  return new Set(
    [
      doc.path,
      doc.path.replace(markdown, ''),
      doc.path.split('/').at(-1)!.replace(markdown, ''),
      doc.title,
      ...doc.aliases,
    ].map(normalizeText),
  );
}
function resolver(docs: Map<string, Document>, paths: Index['paths'], names: Multi) {
  return (source: Document, ref: Reference, keys: Set<string>): Resolution => {
    try {
      // An exact root path is the highest priority match. Its backlink alone
      // invalidates the result when the target moves or disappears.
      if (ref.target.startsWith('/') && !ref.target.includes('#') && !ref.target.includes('%')) {
        const id = paths.get(ref.target.slice(1));
        if (id) return { id, anchor: '' };
      }
      const [raw, ...hash] = ref.target.split('#');
      const name = decodeURIComponent(raw!).normalize('NFC');
      const anchor = slug(decodeURIComponent(hash.join('#')));
      const dirs = name.startsWith('/') ? [] : source.path.split('/').slice(0, -1);
      if (/[\\:\p{Cc}]/u.test(name) || name.startsWith('//')) return { issue: 'invalid' };
      for (const part of name.split('/')) {
        if (part === '..') {
          if (!dirs.length) return { issue: 'invalid' };
          dirs.pop();
        } else if (part && part !== '.') dirs.push(part);
      }
      let id: string | null | undefined = source.id;
      if (name) {
        const local = dirs.join('/');
        const direct = paths.get(local);
        if (!direct) keys.add(normalizeText(local));
        const lookup = (path: string) => {
          const key = normalizeText(path);
          keys.add(key);

          const ids = names.get(key);
          return (
            paths.get(path) ??
            (!markdown.test(path) ? paths.get(path + '.md') : undefined) ??
            (ids?.size === 1 ? ids.values().next().value : ids ? null : undefined)
          );
        };
        id = direct ?? paths.get(local + '.md');
        if (!id && ref.format === 'wiki' && !name.startsWith('.'))
          id = lookup(name.replace(/^\//, ''));
        if (id === undefined) id = lookup(local);
        if (id === null) return { issue: 'ambiguous' };
        if (!id) return { issue: 'missing' };
      }
      if (anchor && !docs.get(id)!.headings.some((h) => h.anchor === anchor))
        return { id, anchor, issue: 'anchor' };
      return { id, anchor };
    } catch {
      return { issue: 'invalid' };
    }
  };
}

export function buildCatalog(
  sources: Source[],
  previous = emptyCatalog(),
  exclude: string[] = [],
  body = false,
  progress: Progress = () => {},
  signal?: AbortSignal,
): Catalog {
  signal?.throwIfAborted();
  const prior = cache.get(previous);
  validateSources(sources, previous.docs);
  const affected = new Set<string>(),
    deleted = new Set<string>(),
    edited = new Set<string>();
  let topologyChanged = !prior;
  const docs = new Map<string, Document>();
  let changed = 0,
    linkCount = 0;
  for (const [i, source] of sources.entries()) {
    if (i % 100 === 0) {
      progress(i, sources.length);
      signal?.throwIfAborted();
    }
    if (exclude.some((prefix) => source.path === prefix || source.path.startsWith(prefix + '/')))
      continue;
    let doc = previous.docs.get(source.id);
    if (!doc || doc.path !== source.path || doc.text !== source.text) {
      try {
        const adapter = adapters.identify(source.path);
        const {
          title,
          tags,
          aliases,
          metadata,
          links,
          headings,
          body: plain,
        } = adapter.parse(source.text, false);
        doc = {
          ...source,
          mime: adapter.mime,
          body: plain,
          fingerprint: fingerprint(source.text),
          bytes: encoder.encode(source.text).length,
          title: title || source.path.split('/').at(-1)!.replace(markdown, ''),
          tags,
          aliases,
          metadata,
          links,
          headings,
        };
      } catch (error) {
        throw Error(source.path + ' · ' + String(error));
      }
      changed++;
      edited.add(source.id);
    }
    if ((linkCount += doc.links.length) > limits.links) throw Error('Too many links');
    docs.set(source.id, doc);
  }

  let paths = prior?.paths ?? new Map<string, string>();
  const names = new Buckets(prior?.names),
    watchers = new Buckets(prior?.dependents),
    incoming = new Buckets(prior?.incoming);
  const invalidate = (key: string) => {
    for (const id of prior?.dependents.get(key) ?? []) affected.add(id);
  };
  if (prior) for (const id of previous.docs.keys()) if (!docs.has(id)) deleted.add(id);
  if (prior && !topologyChanged) {
    let i = 0;
    for (const id of docs.keys())
      if (previous.snapshot.nodes[i++]?.id !== id) {
        topologyChanged = true;
        break;
      }
  }
  const changes = prior ? [...deleted, ...edited] : [...docs.keys()];
  // Remove old paths before inserting new ones so atomic path swaps work.
  for (const id of changes) {
    const old = prior ? previous.docs.get(id) : undefined,
      doc = docs.get(id);
    if (old?.path !== doc?.path) {
      if (prior && paths === prior.paths) paths = new Map(paths);
      if (old) {
        for (const ref of prior?.incoming.get(id) ?? []) affected.add(ref);
        paths.delete(old.path);
        invalidate(normalizeText(old.path));
        invalidate(normalizeText(old.path.replace(markdown, '')));
      }
      topologyChanged = true;
    }
    const before = namesOf(old),
      after = namesOf(doc);
    for (const key of before)
      if (!after.has(key)) {
        names.change(key, id, false);
        invalidate(key);
      }
    for (const key of after)
      if (!before.has(key)) {
        names.change(key, id, true);
        invalidate(key);
      }
    if (old && doc && JSON.stringify(old.headings) !== JSON.stringify(doc.headings))
      for (const ref of prior?.incoming.get(id) ?? []) affected.add(ref);
    affected.add(id);
  }
  for (const id of changes) {
    const doc = docs.get(id);
    if (doc && paths.get(doc.path) !== id) {
      paths.set(doc.path, id);
      if (prior) {
        invalidate(normalizeText(doc.path));
        invalidate(normalizeText(doc.path.replace(markdown, '')));
      }
    }
  }
  const resolve = resolver(docs, paths, names.value);
  const refs = new Map<string, Resolution[]>(),
    rows = new Map<string, GraphEdge[]>(),
    dependencies: Multi = new Map();
  const edges: GraphEdge[] = [],
    nodes: GraphNode[] = [],
    byId = new Map<string, GraphNode>();
  for (const id of affected) {
    for (const key of prior?.keys.get(id) ?? []) watchers.change(key, id, false);
    for (const e of prior?.outgoing.get(id) ?? []) incoming.change(e.target, id, false);
  }
  let budget = body ? 8_000_000 : 0;
  for (const doc of docs.values()) {
    if (nodes.length % 100 === 0) signal?.throwIfAborted();
    const { id, path, title, aliases, tags, metadata } = doc;
    const content = doc.body.slice(0, Math.min(32768, budget));
    budget -= content.length;
    let row = prior?.outgoing.get(id);
    if (row && !affected.has(id)) {
      refs.set(id, previous.refs.get(id)!);
      dependencies.set(id, prior!.keys.get(id)!);
    } else {
      const keys = new Set<string>();
      row = [];
      const outgoing = new Map<string, { weight: number; formats: Set<Reference['format']> }>();
      refs.set(
        id,
        doc.links.map((link) => {
          const result = resolve(doc, link, keys);
          if (result.id && result.id !== id) {
            const group = outgoing.get(result.id) ?? {
              weight: 0,
              formats: new Set<Reference['format']>(),
            };
            group.weight++;
            group.formats.add(link.format);
            outgoing.set(result.id, group);
          }
          return result;
        }),
      );
      for (const [target, { weight, formats }] of outgoing)
        row.push({
          id: id + '>' + target,
          source: id,
          target,
          directed: true,
          kind: 'link',
          weight,
          formats: [...formats],
        });

      dependencies.set(id, keys);
      for (const key of keys) watchers.change(key, id, true);
      for (const e of row) incoming.change(e.target, id, true);
      const old = prior?.outgoing.get(id);
      if (old && JSON.stringify(row) === JSON.stringify(old)) row = old;
      else topologyChanged = true;
    }
    rows.set(id, row);
    for (const edge of row) edges.push(edge);
    const old = prior?.nodes.get(id);
    const reuse =
      old && old.content === content && !edited.has(id) && previous.refs.get(id) === refs.get(id);
    if (!reuse) affected.add(id);
    const node = reuse
      ? old
      : {
          id,
          path,
          title,
          aliases,
          tags,
          metadata,
          content,
          links: doc.links.map((l) => l.target),
          broken: refs.get(id)!.some((r) => !!r.issue),
        };
    byId.set(id, node);
    nodes.push(node);
  }
  progress(sources.length, sources.length);
  signal?.throwIfAborted();
  const result: Catalog = {
    docs,
    refs,
    snapshot: { nodes, edges, revision: previous.snapshot.revision + 1, updatedAt: Date.now() },
    changed,
    duplicates: 0,
    affected: [...affected],
    topologyChanged,
  };
  cache.set(result, {
    paths,
    names: names.value,
    dependents: watchers.value,
    keys: dependencies,
    incoming: incoming.value,
    outgoing: rows,
    nodes: byId,
  });
  return result;
}

export function checkCatalog(catalog: Catalog) {
  const index = cache.get(catalog);
  if (
    !index ||
    index.paths.size !== catalog.docs.size ||
    catalog.refs.size !== catalog.docs.size ||
    catalog.snapshot.nodes.length !== catalog.docs.size
  )
    throw Error('Incomplete index');
  let count = 0;
  for (const [id, doc] of catalog.docs) {
    if (
      index.paths.get(doc.path) !== id ||
      catalog.refs.get(id)?.length !== doc.links.length ||
      fingerprint(doc.text) !== doc.fingerprint
    )
      throw Error('Invalid document index');
    for (const k of index.keys.get(id)!)
      if (!index.dependents.get(k)?.has(id)) throw Error('Missing dependency');
    for (const e of index.outgoing.get(id)!) {
      if (
        e !== catalog.snapshot.edges[count++] ||
        !catalog.docs.has(e.target) ||
        !index.incoming.get(e.target)?.has(id)
      )
        throw Error('Invalid edge index');
    }
  }
  if (count !== catalog.snapshot.edges.length) throw Error('Missing edge');
  for (const [id, refs] of index.incoming)
    for (const src of refs)
      if (!index.outgoing.get(src)?.some((e) => e.target === id)) throw Error('Stale backlink');
}
export type Change =
  | { type: 'put'; source: Source }
  | { type: 'delete'; id: string }
  | { type: 'move'; id: string; path: string };
export function transact(
  sources: Source[],
  previous: Catalog,
  changes: readonly Change[],
  signal?: AbortSignal,
) {
  const staged = new Map(sources.map((s) => [s.id, s]));
  for (const op of changes) {
    signal?.throwIfAborted();
    if (op.type === 'put') staged.set(op.source.id, op.source);
    else {
      const source = staged.get(op.id);
      if (!source) throw Error('Unknown document');
      if (op.type === 'delete') staged.delete(op.id);
      else staged.set(op.id, { ...source, path: op.path });
    }
  }
  const next = [...staged.values()];
  return { sources: next, catalog: buildCatalog(next, previous, [], false, undefined, signal) };
}
