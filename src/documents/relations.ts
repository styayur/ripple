import { normalizeText } from '../core/query-parser';
import type { GraphEdge, Inference } from '../core/types';
import type { Catalog } from './model';
import type { Settings } from '../workspace/portable';
import { terms } from '../core/semantic';

export function relations(catalog: Catalog) {
  const result = [];
  for (const doc of catalog.docs.values()) {
    const refs = catalog.refs.get(doc.id)!;
    for (const [i, link] of doc.links.entries()) {
      const target = refs[i]?.id;
      if (target && doc.id !== target)
        result.push({
          version: 1,
          id: doc.id + '#' + i,
          source: doc.id,
          target,
          directed: true,
          type: link.format === 'wiki' ? 'wiki' : 'explicit',
          provenance: { format: link.format, ordinal: i, value: link.target },
          inferred: false,
          confidence: 1,
          explanation: 'Document reference',
          weight: 1,
        });
    }
  }
  for (const e of catalog.snapshot.edges)
    if (e.inference)
      result.push({
        version: 1,
        id: e.id!,
        source: e.source,
        target: e.target,
        directed: false,
        inferred: true,
        type: e.inference.type,
        confidence: e.inference.confidence,
        explanation: e.inference.explanation,
        provenance: { format: e.inference.type, value: e.inference.value },
        weight: e.weight!,
      });
  return result;
}

// Sparse deterministic candidates. Adjacent members represent a shared value without a quadratic clique.
export function hybrid(
  catalog: Catalog,
  settings: Pick<Settings, 'weights' | 'inferred' | 'body'>,
) {
  const { weights } = settings;
  const adjusted = weights.wiki !== 1 || weights.markdown !== 1;
  if (!settings.inferred && !adjusted) return catalog;
  const edges: GraphEdge[] = [];
  const recent = new Map<string, string>(),
    tokens = new Map<string, Set<string>>();
  const unique = new Set<string>();
  function add(a: string, b: string, inference: Inference) {
    const id = inference.type + ':' + a + '>' + b;
    if (unique.has(id)) return;
    unique.add(id);
    if (edges.length >= 500000) throw Error('Relation limit');
    edges.push({
      id,
      source: a,
      target: b,
      directed: false,
      weight: weights[inference.type],
      inference,
    });
  }
  const occurrences = new Map<string, number>();
  if (adjusted)
    for (const doc of catalog.docs.values()) {
      const refs = catalog.refs.get(doc.id)!;
      doc.links.forEach((link, i) => {
        const target = refs[i]?.id;
        if (target && target !== doc.id) {
          const key = doc.id + '>' + target;
          occurrences.set(
            key,
            (occurrences.get(key) ?? 0) +
              (link.format === 'wiki' ? weights.wiki : weights.markdown),
          );
        }
      });
    }
  for (const edge of catalog.snapshot.edges) {
    if (edge.inference) continue;
    if (!adjusted) {
      edges.push(edge);
      continue;
    }
    edges.push({ ...edge, weight: occurrences.get(edge.id!)! });
  }
  if (settings.inferred)
    for (const node of catalog.snapshot.nodes) {
      const id = node.id;
      for (const type of ['tag', 'metadata'] as const) {
        const values = type === 'tag' ? node.tags : node.metadata;
        for (const value of new Set(values.map(normalizeText))) {
          if (!value || (type === 'metadata' && /^(tags?|aliases?|title) /.test(value))) continue;
          const key = type + ':' + value;
          const previous = recent.get(key);
          if (previous)
            add(previous, id, {
              type,
              value,
              confidence: type === 'tag' ? 0.8 : 0.65,
              explanation: 'Shared ' + type + ' · ' + value,
            });
          recent.set(key, id);
        }
      }
      if (settings.body && node.content) {
        const words = new Set(terms(node.content.slice(0, 2048)).slice(0, 128));
        tokens.set(id, words);
        const candidates = new Set<string>();
        for (const word of words) {
          const key = 'word:' + word;
          const candidate = recent.get(key);
          if (candidate && candidates.size < 8) candidates.add(candidate);
          recent.set(key, id);
        }
        for (const other of candidates) {
          const before = tokens.get(other)!;
          let n = 0;
          for (const word of words) if (before.has(word)) n++;
          const score = n / (words.size + before.size - n);
          if (n >= 3 && score >= 0.5)
            add(other, id, {
              type: 'similarity',
              value: 'jaccard-v1',
              confidence: score,
              explanation: 'Token Jaccard · ' + score.toFixed(3),
            });
        }
      }
    }
  return { ...catalog, topologyChanged: true, snapshot: { ...catalog.snapshot, edges } };
}

// A stable explicit graph can still have different evidence or weight. Check
// only rows invalidated by parsing, link resolution or the ordered body budget.
export function canReuseRelations(old: Catalog, next: Catalog, before: Settings, after: Settings) {
  if (
    next.topologyChanged ||
    before.inferred !== after.inferred ||
    before.body !== after.body ||
    JSON.stringify(before.weights) !== JSON.stringify(after.weights)
  )
    return false;
  const weighted = before.weights.wiki !== before.weights.markdown;
  if (!weighted && !before.inferred) return true;
  for (const id of next.affected) {
    const a = old.docs.get(id),
      b = next.docs.get(id);
    if (!a || !b) return false;
    if (
      weighted &&
      (a.links.length !== b.links.length ||
        a.links.some(
          (l, i) =>
            l.format !== b.links[i]!.format ||
            old.refs.get(id)![i]!.id !== next.refs.get(id)![i]!.id,
        ))
    )
      return false;
    if (
      before.inferred &&
      (JSON.stringify(a.tags) !== JSON.stringify(b.tags) ||
        JSON.stringify(a.metadata) !== JSON.stringify(b.metadata) ||
        before.body)
    )
      return false;
  }
  return true;
}
