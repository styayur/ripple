import MarkdownIt from 'markdown-it';
import { parseDocument } from 'yaml';
import { isRecord, strings } from '../core/types';
import { normalizeText } from '../core/query-parser';
export interface Reference {
  format: 'markdown' | 'wiki' | 'html';
  target: string;
}
export type Piece = {
  tag: string;
  close?: boolean;
  text?: string;
  ref?: Reference;
  anchor?: string;
};
export const slug = (text: string) =>
  normalizeText(text)
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .replace(/ /g, '-');

function newParser() {
  const parser = new MarkdownIt('commonmark', { html: false, maxNesting: 32 }).enable([
    'table',
    'strikethrough',
  ]);
  parser.inline.ruler.before('link', 'wiki', (state, silent) => {
    const start = state.pos;
    if (!state.src.startsWith('[[', start)) return false;
    const match = /^\[\[([^\n[\]|]{1,1024})(?:\|([^\n[\]]{0,512}))?\]\]/.exec(
      state.src.slice(start, start + 1542),
    );
    if (!match || start + match[0].length > state.posMax) return false;
    if (!silent) {
      const token = state.push('wiki', '', 0);
      token.content = match[2] || match[1]!;
      token.attrSet('target', match[1]!.trim());
    }
    state.pos += match[0].length;
    return true;
  });

  return parser;
}
let parser: ReturnType<typeof newParser> | undefined;
function frontmatter(text: string) {
  if (!text.startsWith('---')) return { props: {} as Record<string, unknown>, body: text };
  const match = /^---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(text);
  if (!match || match.index !== 0) return { props: {} as Record<string, unknown>, body: text };
  if (match[1]!.length > 16384) throw Error('YAML exceeds 16 KiB');
  const doc = parseDocument(match[1]!, {
    version: '1.2',
    schema: 'core',
    strict: true,
    uniqueKeys: true,
  });
  if (doc.errors.length || doc.warnings.length) throw Error('Invalid YAML');
  const props: unknown = doc.toJS({ maxAliasCount: 0 }) ?? {};
  if (!isRecord(props)) throw Error('Expected YAML mapping');
  return { props, body: text.slice(match[0].length) };
}

export function parseMarkdown(text: string, includePreview = false) {
  const { props, body } = frontmatter(text);
  const aliases = strings(props.aliases ?? props.alias);
  const tags = new Set(
    strings(props.tags ?? props.tag)
      .flatMap((value) => value.split(/[,\s]+/))
      .filter(Boolean)
      .map((value) => value.replace(/^#/, '')),
  );
  const metadata = Object.entries(props).flatMap(([key, value]) =>
    (Array.isArray(value) ? value : [value])
      .filter((item) => ['string', 'boolean', 'number'].includes(typeof item))
      .map((item) => key + ' ' + String(item)),
  );
  const headings: { level: number; title: string; anchor: string }[] = [];
  const links: Reference[] = [];
  const pieces: Piece[] = [];
  const seen = new Map<string, number>();
  parser ??= newParser();
  const tokens = parser.parse(body, {});
  let count = 0;
  function emit(part: Piece) {
    if (++count > 80_000) throw Error('Document too complex');
    if (includePreview) pieces.push(part);
  }
  for (const [index, block] of tokens.entries()) {
    if (block.type === 'heading_open') {
      const next = tokens[index + 1]!;
      const title = (next.children ?? [])
        .map((t) => t.content)
        .join('')
        .trim();
      const key = slug(title),
        n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      const anchor = n ? key + '-' + n : key;
      headings.push({ level: Number(block.tag[1]), title, anchor });
      emit({ tag: block.tag, anchor });
      continue;
    }
    for (const token of block.children ?? [block]) {
      const kind = token.type;
      if (kind === 'wiki' || kind === 'link_open') {
        const target = String(token.attrGet(kind === 'wiki' ? 'target' : 'href') ?? '');
        const ref: Reference = { format: kind === 'wiki' ? 'wiki' : 'markdown', target };
        if (target && !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) links.push(ref);
        emit({ tag: 'a', ref });
        if (kind === 'wiki') {
          emit({ tag: 'text', text: token.content });
          emit({ tag: 'a', close: true });
        }
      } else if (kind === 'text') {
        for (const match of token.content.matchAll(/(?:^|[\s(])#([\p{L}\p{N}\p{M}_/-]+)/gu))
          tags.add(match[1]!);
        emit({ tag: 'text', text: token.content });
      } else if (kind === 'code_inline' || kind === 'fence' || kind === 'code_block') {
        emit({ tag: kind === 'code_inline' ? 'code' : 'pre', text: token.content });
      } else if (kind === 'image') emit({ tag: 'text', text: token.content });
      else if (kind === 'softbreak') emit({ tag: 'text', text: '\n' });
      else if (token.tag) emit({ tag: token.tag, close: token.nesting === -1 });
    }
  }
  if (links.length > 10000 || headings.length > 4096 || tags.size > 1024 || metadata.length > 1024)
    throw Error('Document metadata limit');
  return {
    title: (typeof props.title === 'string' ? props.title : '') || headings[0]?.title || '',
    aliases,
    tags: [...tags],
    metadata,
    headings,
    links,
    pieces,
  };
}
