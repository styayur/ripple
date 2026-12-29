import { parseMarkdown, slug } from './markdown';
import { limits, validateSources, markdown } from './import';
import type { Progress, Source } from './import';
import type { Reference } from './markdown';
import type { GraphEdge, GraphNode } from '../core/types';
import { normalizeText } from '../core/query-parser';

import { emptyCatalog } from './model';
import type { Catalog, Document, Resolution } from './model';
export function mergeFiles(previous: Source[], files: Map<string, string>) {
  const map = new Map(previous.map((source) => [source.path, source]));
  for (const [path, text] of files)
    map.set(path, { path, text, id: map.get(path)?.id ?? 'd-' + crypto.randomUUID() });
  return [...map.values()];
}
function resolver(docs: Map<string, Document>) {
  const paths = new Map<string, string>();
  const names = new Map<string, string | null>();
  function add(name: string, id: string) {
    const key = normalizeText(name);
    names.set(key, names.has(key) && names.get(key) !== id ? null : id);
  }
  for (const { id, path, title, aliases } of docs.values()) {
    paths.set(path, id);
    add(path, id);
    add(path.replace(markdown, ''), id);
    add(path.split('/').at(-1)!.replace(markdown, ''), id);
    add(title, id);
    for (const name of aliases) add(name, id);
  }
  function lookup(path: string) {
    return (
      paths.get(path) ??
      (!markdown.test(path) ? paths.get(path + '.md') : undefined) ??
      names.get(normalizeText(path))
    );
  }
  return (source: Document, ref: Reference): Resolution => {
    try {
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
        id = paths.get(local) ?? paths.get(local + '.md');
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
): Catalog {
  validateSources(sources);
  const docs = new Map<string, Document>();
  let changed = 0,
    linkCount = 0;
  for (const [i, source] of sources.entries()) {
    if (i % 100 === 0) progress(i, sources.length);
    if (exclude.some((prefix) => source.path === prefix || source.path.startsWith(prefix + '/')))
      continue;
    let doc = previous.docs.get(source.id);
    if (!doc || doc.path !== source.path || doc.text !== source.text) {
      try {
        const { title, tags, aliases, metadata, links, headings } = parseMarkdown(source.text);
        doc = {
          ...source,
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
    }
    if ((linkCount += doc.links.length) > limits.links) throw Error('Too many links');
    docs.set(source.id, doc);
  }
  const resolve = resolver(docs),
    refs = new Map<string, Resolution[]>();
  const edges: GraphEdge[] = [],
    nodes: GraphNode[] = [];
  let budget = body ? 8_000_000 : 0;
  for (const doc of docs.values()) {
    const { id, path, title, aliases, tags, metadata } = doc;
    const content = doc.text.slice(0, Math.min(32768, budget));
    budget -= content.length;
    nodes.push({ id, path, title, aliases, tags, metadata, content });
    const outgoing = new Map<string, { weight: number; formats: Set<Reference['format']> }>();
    refs.set(
      id,
      doc.links.map((link) => {
        const result = resolve(doc, link);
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
      edges.push({
        id: id + '>' + target,
        source: id,
        target,
        directed: true,
        kind: 'link',
        weight,
        formats: [...formats],
      });
  }
  progress(sources.length, sources.length);
  return {
    docs,
    refs,
    snapshot: { nodes, edges, revision: previous.snapshot.revision + 1, updatedAt: Date.now() },
    changed,
    duplicates: 0,
  };
}
