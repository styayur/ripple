import { isRecord } from '../core/types';
import { validateSources, limits } from './import';
import type { Source } from './import';
import type { Catalog } from './model';
import { csv } from '../workspace/portable';
import { relations } from './relations';
import { parseQuery } from '../core/query-parser';
import { scoreGraph } from '../core/scoring';

export function graphJSON(catalog: Catalog) {
  return {
    version: 1,
    relations: relations(catalog),
    nodes: catalog.snapshot.nodes.map((node) => ({ ...node, version: 1, content: undefined })),
    edges: catalog.snapshot.edges,
  };
}
export function documents(catalog: Catalog) {
  return [...catalog.docs.values()].map(
    ({ id, path, text, mime, fingerprint, title, metadata, links }) => ({
      version: 1,
      id,
      path,
      text,
      mime,
      fingerprint,
      title,
      metadata,
      links,
    }),
  );
}
export function queryResults(catalog: Catalog, query: string) {
  const parsed = parseQuery(query);
  return scoreGraph(catalog.snapshot, parsed)
    .filter((s) => !s.excluded)
    .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
    .map((s) => ({ version: 1, id: s.id, score: s.total, reasons: s.reasons, query }));
}
export function diagnostic(error: unknown) {
  const message = String(error);
  const code =
    error instanceof Error && error.name === 'AbortError'
      ? 'cancelled'
      : /QuotaExceeded/.test(message)
        ? 'quota'
        : /Encrypted PDF/.test(message)
          ? 'encrypted'
          : /limit|too large|exceeds/i.test(message)
            ? 'limit'
            : /no readable text/.test(message)
              ? 'no_text'
              : /encoding|UTF-8/i.test(message)
                ? 'encoding'
                : /Unsupported/.test(message)
                  ? 'unsupported'
                  : 'invalid';
  return { version: 1, code, message };
}
// JSON string literals keep apostrophes, CRLF, leading controls and spreadsheet formulae reversible.
export function sourceCSV(sources: Source[]) {
  return csv([
    ['id', 'path_json', 'text_json'],
    ...sources.map((s) => [s.id, JSON.stringify(s.path), JSON.stringify(s.text)]),
  ]);
}
function rows(input: string) {
  const result: string[][] = [];
  let field = '',
    row: string[] = [],
    quoted = false,
    closed = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',' || c === '\r' || c === '\n') {
      row.push(field);
      field = '';
      closed = false;
      if (row.length > 16) throw Error('CSV column limit');
      if (c !== ',') {
        if (c === '\r' && input[i + 1] === '\n') i++;
        result.push(row);
        row = [];
        if (result.length > limits.files + 1) throw Error('CSV row limit');
      }
    } else if (closed) throw Error('Invalid CSV delimiter');
    else if (c === '"') {
      if (field) throw Error('Invalid CSV quote');
      quoted = true;
    } else field += c;
    if (field.length > limits.file * 6) throw Error('CSV field limit');
  }
  if (quoted) throw Error('Unclosed CSV quote');
  if (row.length || field || closed) result.push([...row, field]);
  return result;
}
export function readSources(text: string, format: 'json' | 'csv') {
  if (text.length > limits.total * 6) throw Error('Exchange size limit');
  let items: unknown;
  if (format === 'csv') {
    const [head, ...records] = rows(text.replace(/^\uFEFF/, ''));
    const header = JSON.stringify(head);
    const encoded = header === JSON.stringify(['id', 'path_json', 'text_json']);
    if (!encoded && header !== JSON.stringify(['path', 'text']))
      throw Error('Unsupported CSV header');
    items = records.map((row) => {
      if (row.length !== head!.length) throw Error('Invalid CSV row');
      return encoded
        ? { version: 1, id: row[0], path: JSON.parse(row[1]!), text: JSON.parse(row[2]!) }
        : { version: 1, id: 'd-' + crypto.randomUUID(), path: row[0], text: row[1] };
    });
  } else items = JSON.parse(text);
  if (!Array.isArray(items) || items.length > limits.files)
    throw Error('Invalid document collection');
  const sources = items.map((item): Source => {
    if (
      !isRecord(item) ||
      item.version !== 1 ||
      typeof item.id !== 'string' ||
      typeof item.path !== 'string' ||
      typeof item.text !== 'string'
    )
      throw Error('Invalid document');
    return { id: item.id, path: item.path, text: item.text };
  });
  validateSources(sources);
  return sources;
}
