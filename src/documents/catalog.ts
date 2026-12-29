import { fingerprint } from '../core/fingerprint';
import { Buckets, Table } from './dependencies';
import { adapters } from './adapters';
import { slug } from './markdown';
import { limits, textBytes, validateSources, markdown } from './import';
import type { Progress, Source } from './import';
import type { Reference } from './markdown';
import type { GraphEdge, GraphNode } from '../core/types';
import { normalizeText } from '../core/query-parser';

import { emptyCatalog } from './model';
import type { Catalog, Document, Resolution } from './model';
export { mergeFiles } from './import';
interface Row {
  edges: GraphEdge[];
  keys: readonly string[];
}
interface Index {
  paths: Map<string, string>;
  names: Buckets;
  dependents: Buckets;
  incoming: Buckets;
  rows: Table<Row>;
  ordinal: Map<string, number>;
  body: boolean;
}
// Keep the lookup tables in the owning realm. A structured clone is still a valid cold start.
const cache = new WeakMap<Catalog, Index>();
const singleFormats = {
  wiki: Object.freeze(['wiki'] as const),
  markdown: Object.freeze(['markdown'] as const),
  html: Object.freeze(['html'] as const),
};
function sameEdges(a: GraphEdge[], b: GraphEdge[]) {
  return (
    a.length === b.length &&
    a.every((e, i) => {
      const other = b[i]!;
      return (
        e.target === other.target &&
        e.weight === other.weight &&
        e.formats!.length === other.formats!.length &&
        e.formats!.every((f, j) => f === other.formats![j])
      );
    })
  );
}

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
function resolver(docs: Map<string, Document>, paths: Index['paths'], names: Buckets) {
  return (source: Document, ref: Reference, keys: Set<string>): Resolution => {
    try {
      // An exact root path is the highest priority match. Its backlink alone
      // invalidates the result when the target moves or disappears.
      if (ref.target.startsWith('/') && !ref.target.includes('#') && !ref.target.includes('%')) {
        const id = paths.get(ref.target.slice(1));
        if (id) return { id, anchor: '' };
      }
      // A single relative segment needs neither URL decoding nor a directory
      // stack. Keep the same local and global negative dependencies.
      if (
        ref.format === 'wiki' &&
        ref.target &&
        !ref.target.startsWith('.') &&
        !/[\\/#%:\p{Cc}]/u.test(ref.target)
      ) {
        const name = ref.target.normalize('NFC');
        const local = source.path.slice(0, source.path.lastIndexOf('/') + 1) + name;
        const direct = paths.get(local);
        if (direct) return { id: direct, anchor: '' };
        const localKey = normalizeText(local);
        keys.add(localKey);
        const relative = paths.get(local + '.md');
        if (relative) return { id: relative, anchor: '' };
        const key = normalizeText(name);
        keys.add(key);
        const match =
          paths.get(name) ??
          (!markdown.test(name) ? paths.get(name + '.md') : undefined) ??
          names.get(key) ??
          names.get(localKey);
        return typeof match === 'string'
          ? { id: match, anchor: '' }
          : { issue: match ? 'ambiguous' : 'missing' };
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
            (typeof ids === 'string' ? ids : ids ? null : undefined)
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
  // Identity and order are checked by value. Callers may reuse and mutate source
  // objects. Never trust the array identity, a fingerprint or a cloned catalog.
  const aligned =
    !!prior &&
    Array.isArray(sources) &&
    sources.length === previous.docs.size &&
    !exclude.length &&
    sources.every((s, i) => {
      const node = previous.snapshot.nodes[i];
      return node && node.id === s.id && node.path === s.path;
    });
  const lengths = aligned ? undefined : validateSources(sources, prior ? previous.docs : undefined);
  let bytesTotal = 0;

  const affected = new Set<string>(),
    deleted = new Set<string>(),
    edited = new Set<string>();
  let topologyChanged =
    !prior || (!aligned && !!prior && !exclude.length && sources.length !== previous.docs.size);
  let docs = aligned ? previous.docs : new Map<string, Document>();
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
    const bytes =
      lengths?.[i] ?? (doc && doc.text === source.text ? doc.bytes : textBytes(source.text));
    if ((bytesTotal += bytes) > limits.total) throw Error('Document size limit');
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
          bytes,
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
    if (!aligned || edited.has(source.id)) {
      if (docs === previous.docs) docs = new Map(docs);
      docs.set(source.id, doc);
    }
  }

  let paths = prior?.paths ?? new Map<string, string>();
  const names = new Buckets(prior?.names),
    watchers = new Buckets(prior?.dependents),
    incoming = new Buckets(prior?.incoming);
  const invalidate = (key: string) => {
    for (const id of prior?.dependents.ids(key) ?? []) affected.add(id);
  };
  if (prior && !aligned) for (const id of previous.docs.keys()) if (!docs.has(id)) deleted.add(id);
  if (prior && !aligned && !topologyChanged) {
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
        for (const ref of prior?.incoming.ids(id) ?? []) affected.add(ref);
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
    if (
      old &&
      doc &&
      (old.headings.length !== doc.headings.length ||
        old.headings.some((h, i) => h.anchor !== doc.headings[i]!.anchor))
    ) {
      // Self references have no graph edge, so they are absent from incoming.
      affected.add(id);
      for (const ref of prior?.incoming.ids(id) ?? []) affected.add(ref);
    }
    if (
      !old ||
      !doc ||
      old.path !== doc.path ||
      old.links.length !== doc.links.length ||
      old.links.some(
        (l, i) => l.target !== doc.links[i]!.target || l.format !== doc.links[i]!.format,
      )
    )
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
  const resolve = resolver(docs, paths, names);
  const rows = new Table(prior?.rows);
  const refs = prior
    ? affected.size
      ? new Map(previous.refs)
      : previous.refs
    : new Map<string, Resolution[]>();
  for (const id of affected) {
    const row = prior?.rows.get(id);
    if (row) {
      for (const key of row.keys) watchers.change(key, id, false);
      for (const edge of row.edges) incoming.change(edge.target, id, false);
    }
    if (!docs.has(id)) {
      rows.set(id, undefined);
      refs.delete(id);
    }
  }
  let processed = 0;
  for (const id of affected) {
    if (++processed % 100 === 0) signal?.throwIfAborted();
    const doc = docs.get(id);
    if (!doc) continue;
    const keys = new Set<string>();
    const outgoing = new Map<string, { weight: number; formats: Reference['format'][] }>();
    refs.set(
      id,
      doc.links.map((link) => {
        const result = resolve(doc, link, keys);
        if (result.id && result.id !== id) {
          const group = outgoing.get(result.id);
          if (group) {
            group.weight++;
            if (!group.formats.includes(link.format)) group.formats.push(link.format);
          } else outgoing.set(result.id, { weight: 1, formats: [link.format] });
        }
        return result;
      }),
    );
    const edges = new Array<GraphEdge>(outgoing.size);
    let edgeIndex = 0;
    for (const [target, { weight, formats }] of outgoing) {
      edges[edgeIndex++] = {
        id: id + '>' + target,
        source: id,
        target,
        directed: true,
        kind: 'link',
        weight,
        formats: formats.length === 1 ? singleFormats[formats[0]!] : formats,
      };
      incoming.change(target, id, true);
    }
    for (const key of keys) watchers.change(key, id, true);
    const old = prior?.rows.get(id);
    const stable = old && sameEdges(old.edges, edges);
    if (!stable) topologyChanged = true;
    rows.set(id, { edges: stable ? old.edges : edges, keys: [...keys] });
  }
  for (const id of edited) affected.add(id);
  const ordinal = aligned ? prior.ordinal : new Map<string, number>();
  const sparse = aligned && !body && !prior.body;
  const nodes: GraphNode[] = sparse ? previous.snapshot.nodes.slice() : [];
  let budget = body ? 8_000_000 : 0;
  for (const id of sparse ? affected : docs.keys()) {
    if (++processed % 100 === 0) signal?.throwIfAborted();
    const doc = docs.get(id)!;
    const { path, title, aliases, tags, metadata } = doc;
    const content = doc.body.slice(0, Math.min(32768, budget));
    budget -= content.length;
    const offset = prior?.ordinal.get(id);
    const old = offset === undefined ? undefined : previous.snapshot.nodes[offset];
    const reuse = old && old.content === content && !affected.has(id);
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
    if (sparse) nodes[offset!] = node;
    else {
      if (!aligned) ordinal.set(id, nodes.length);
      nodes.push(node);
    }
  }
  let edges = previous.snapshot.edges;
  if (topologyChanged) {
    const flat: GraphEdge[] = [];
    for (const id of docs.keys()) for (const edge of rows.get(id)!.edges) flat.push(edge);
    edges = flat;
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
    names,
    dependents: watchers,
    incoming,
    rows,
    ordinal,
    body,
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
    for (const k of index.rows.get(id)!.keys)
      if (!index.dependents.has(k, id)) throw Error('Missing dependency');
    for (const e of index.rows.get(id)!.edges) {
      if (
        e !== catalog.snapshot.edges[count++] ||
        !catalog.docs.has(e.target) ||
        !index.incoming.has(e.target, id)
      )
        throw Error('Invalid edge index');
    }
  }
  if (count !== catalog.snapshot.edges.length) throw Error('Missing edge');
  for (const [id] of index.incoming.entries())
    for (const src of index.incoming.ids(id))
      if (!index.rows.get(src)?.edges.some((e) => e.target === id)) throw Error('Stale backlink');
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
