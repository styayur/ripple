import type { GraphAnalysis } from '../core/graph-algorithms';
import type { GraphEdge, GraphNode } from '../core/types';
import type { Catalog, Document, Resolution } from './model';
import type { Workspace } from '../workspace/portable';
import type { reconcile } from './folders';

export type Result = {
  diff?: ReturnType<typeof reconcile>['diff'];
  workspace: Workspace;
  catalog: Catalog;
  analysis: GraphAnalysis;
};

// The full result contains repeated source strings, IDs, and three views of
// the same links. Transfer ordinal columns for large explicit graphs only.
// The sender retains its own catalog; none of its live buffers are detached.
type Metadata = Pick<
  Document,
  | 'mime'
  | 'bytes'
  | 'fingerprint'
  | 'title'
  | 'links'
  | 'headings'
  | 'aliases'
  | 'tags'
  | 'metadata'
> & { body?: string; length: number };
const syntax = ['wiki', 'markdown', 'html'] as const;
export function pack({ catalog, workspace, analysis, diff }: Result) {
  const { nodes, edges, revision, updatedAt } = catalog.snapshot;
  const index = new Map<string, number>();
  const meta: Metadata[] = [];
  let references = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (workspace.sources[i]?.id !== n.id) throw Error('Unaligned transfer');
    const d = catalog.docs.get(n.id)!;
    const { mime, bytes, fingerprint, title, links, headings, aliases, tags, metadata } = d;
    meta.push({
      mime,
      bytes,
      fingerprint,
      title,
      links,
      headings,
      aliases,
      tags,
      metadata,
      length: n.content.length,
      ...(d.body === d.text ? {} : { body: d.body }),
    });
    references += links.length;
    index.set(n.id, i);
  }
  const targets = new Int32Array(references);
  const diagnostics: Resolution[] = [];
  let offset = 0;
  for (const node of nodes)
    for (const ref of catalog.refs.get(node.id)!) {
      targets[offset++] =
        ref.id && !ref.issue && ref.anchor === '' ? index.get(ref.id)! : -diagnostics.push(ref);
    }
  const links = new Uint32Array(edges.length * 4);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    if (e.inference || !e.formats) throw Error('Expected explicit reference');
    links[i * 4] = index.get(e.source)!;
    links[i * 4 + 1] = index.get(e.target)!;
    links[i * 4 + 2] = e.weight!;
    let code = 0;
    for (const format of e.formats) code = (code << 2) | (syntax.indexOf(format) + 1);
    links[i * 4 + 3] = code;
  }
  const order = new Uint32Array(nodes.length),
    ranks = new Float64Array(nodes.length);
  let i = 0;
  for (const [id, score] of analysis.importance) {
    order[i] = index.get(id)!;
    ranks[i++] = score;
  }
  const labels = [...analysis.groups.keys()];
  const labelIndex = new Map(labels.map((key, i) => [key, i]));
  const groups = Uint32Array.from(nodes, (n) => labelIndex.get(analysis.communities.get(n.id)!)!);
  const value = {
    packed: true,
    workspace,
    meta,
    targets,
    diagnostics,
    links,
    order,
    ranks,
    groups,
    labels,
    revision,
    updatedAt,
    changed: catalog.changed,
    duplicates: catalog.duplicates,
    affected: catalog.affected,
    topologyChanged: catalog.topologyChanged,
    ...(diff ? { diff } : {}),
  };
  return {
    value,
    transfer: [targets.buffer, links.buffer, order.buffer, ranks.buffer, groups.buffer],
  };
}

export function unpack(data: ReturnType<typeof pack>['value']): Result {
  const {
    workspace,
    meta,
    targets,
    links,
    order,
    ranks,
    revision,
    updatedAt,
    changed,
    duplicates,
    affected,
    topologyChanged,
  } = data;
  const docs = new Map<string, Document>(),
    refs = new Map<string, Resolution[]>(),
    nodes: GraphNode[] = [],
    edges: GraphEdge[] = [];
  const adjacency = new Map<string, Set<string>>(),
    communities = new Map<string, string>(),
    groups = new Map<string, string[]>(),
    importance = new Map<string, number>();
  const idAt = (i: number) => workspace.sources[i]!.id;
  let cursor = 0;
  for (let i = 0; i < meta.length; i++) {
    const source = workspace.sources[i]!,
      { id, path } = source;
    const { mime, bytes, fingerprint, title, links, headings, aliases, tags, metadata, length } =
      meta[i]!;
    const body = meta[i]!.body ?? source.text;
    docs.set(id, {
      ...source,
      mime,
      bytes,
      fingerprint,
      title,
      links,
      headings,
      aliases,
      tags,
      metadata,
      body,
    });
    const resolutions = links.map(() => {
      const target = targets[cursor++]!;
      return target < 0 ? data.diagnostics[-1 - target]! : { id: idAt(target), anchor: '' };
    });
    refs.set(id, resolutions);
    nodes.push({
      id,
      path,
      title,
      aliases,
      tags,
      metadata,
      content: body.slice(0, length),
      links: links.map((l) => l.target),
      broken: resolutions.some((r) => !!r.issue),
    });
    adjacency.set(id, new Set());
    communities.set(id, data.labels[data.groups[i]!]!);
  }
  for (let i = 0; i < order.length; i++) {
    const id = idAt(order[i]!);
    importance.set(id, ranks[i]!);
    const key = communities.get(id)!;
    let members = groups.get(key);
    if (!members) groups.set(key, (members = []));
    members.push(id);
  }
  const formats = new Map<number, NonNullable<GraphEdge['formats']>>();
  const bridges: GraphEdge[] = [];
  for (let i = 0; i < links.length; i += 4) {
    const source = idAt(links[i]!),
      target = idAt(links[i + 1]!),
      code = links[i + 3]!;
    if (!formats.has(code)) {
      const list: (typeof syntax)[number][] = [];
      for (let k = code; k; k >>= 2) list.unshift(syntax[(k & 3) - 1]!);
      formats.set(code, Object.freeze(list));
    }
    const edge: GraphEdge = {
      id: source + '>' + target,
      source,
      target,
      kind: 'link',
      directed: true,
      weight: links[i + 2]!,
      formats: formats.get(code)!,
    };
    edges.push(edge);
    adjacency.get(source)!.add(target);
    adjacency.get(target)!.add(source);
    if (communities.get(source) !== communities.get(target)) bridges.push(edge);
  }
  return {
    workspace,
    catalog: {
      docs,
      refs,
      changed,
      duplicates,
      affected,
      topologyChanged,
      snapshot: { nodes, edges, revision, updatedAt },
    },
    analysis: { adjacency, communities, groups, importance, bridges },
    ...(data.diff ? { diff: data.diff } : {}),
  };
}
