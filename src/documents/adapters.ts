import { parseMarkdown, slug } from './markdown';
import { pdfText } from './pdf';
import type { Piece, Reference } from './markdown';
export type Parsed = ReturnType<typeof parseMarkdown> & { body: string };
export interface DocumentAdapter {
  readonly mime: string;
  readonly extensions: readonly string[];
  extract(bytes: Uint8Array): string | Promise<string>;
  parse(text: string, preview: boolean): Parsed;
}
const decoder = new TextDecoder('utf-8', { fatal: true });
const text = (bytes: Uint8Array) => decoder.decode(bytes);
function plain(body: string, preview: boolean): Parsed {
  return {
    title: '',
    aliases: [],
    tags: [],
    headings: [],
    metadata: [],
    links: [],
    body,
    pieces: preview ? [{ tag: 'pre', text: body }] : [],
  };
}
function entities(value: string) {
  return value.replace(
    /&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi,
    (_, code: string) => {
      if (code.startsWith('#')) {
        const n =
          code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�';
      }
      return (
        { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>
      )[code.toLowerCase()]!;
    },
  );
}
// Tokenize into inert text and internal references. Never create a browsing context.
function html(source: string, preview: boolean): Parsed {
  const parsed = plain('', false);
  const body: string[] = [];
  const pieces: Piece[] = [];
  let hidden = '',
    heading = '',
    inHeading = false,
    title = false,
    link = false,
    tokens = 0;
  for (const [token] of source.matchAll(/<!--[\s\S]{0,16384}?-->|<[^<>]{1,8192}>|[^<]+|</g)) {
    if (++tokens > 80000) throw Error('HTML complexity limit');
    const tag = /^<(\/?)([A-Za-z][\w-]*)\b/.exec(token);
    if (tag) {
      const name = tag[2]!.toLowerCase(),
        end = !!tag[1];
      if (hidden) {
        if (end && name === hidden) hidden = '';
        continue;
      }
      if (
        ['script', 'style', 'template', 'iframe', 'object', 'svg', 'noscript'].includes(name) &&
        !end
      ) {
        hidden = name;
        continue;
      }
      if (name === 'title') title = !end;
      if (/^h[1-6]$/.test(name)) {
        if (end && heading) {
          parsed.headings.push({ level: Number(name[1]), title: heading, anchor: slug(heading) });
          if (!parsed.title) parsed.title = heading;
        }
        heading = '';
        inHeading = !end;
      }
      if (['br', 'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr'].includes(name)) {
        body.push('\n');
        if (preview) pieces.push({ tag: 'text', text: '\n' });
      }
      if (name === 'a') {
        if (link && preview) pieces.push({ tag: 'a', close: true });
        link = false;
        if (!end) {
          const href = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(token);
          const target = entities(href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim();
          if (target && target.length <= 1024 && !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) {
            const ref: Reference = { format: 'html', target };
            parsed.links.push(ref);
            link = true;
            if (preview) pieces.push({ tag: 'a', ref });
          }
        }
      }
    } else if (!hidden && !token.startsWith('<!')) {
      const value = entities(token);
      if (title) {
        parsed.title += value;
        continue;
      }
      if (inHeading) heading += value;
      body.push(value);
      if (preview) pieces.push({ tag: 'text', text: value });
    }
  }
  if (parsed.links.length > 10000 || parsed.headings.length > 4096)
    throw Error('HTML metadata limit');
  return { ...parsed, pieces, body: body.join('').trim() };
}
export class AdapterRegistry {
  private extensions = new Map<string, DocumentAdapter>();
  private media = new Map<string, DocumentAdapter>();
  register(adapter: DocumentAdapter) {
    if (
      !adapter.mime ||
      this.media.has(adapter.mime) ||
      !adapter.extensions.length ||
      adapter.extensions.some((ext) => !/^[a-z0-9]+$/.test(ext) || this.extensions.has(ext))
    )
      throw Error('Invalid or duplicate adapter');
    this.media.set(adapter.mime, adapter);
    for (const ext of adapter.extensions) this.extensions.set(ext, adapter);
    return this;
  }
  identify(path: string, mime = '') {
    const adapter =
      this.extensions.get(path.split('.').at(-1)!.toLowerCase()) ??
      this.media.get(mime.split(';')[0]!.trim().toLowerCase());
    if (!adapter) throw Error('Unsupported document type');
    return adapter;
  }
}
export const adapters = /* @__PURE__ */ (() =>
  new AdapterRegistry()
    .register({
      mime: 'text/markdown',
      extensions: ['md', 'mdown', 'markdown'],
      extract: text,
      parse: (source, preview) => ({ ...parseMarkdown(source, preview), body: source }),
    })
    .register({ mime: 'text/plain', extensions: ['txt'], extract: text, parse: plain })
    .register({ mime: 'text/html', extensions: ['htm', 'html'], extract: text, parse: html })
    .register({ mime: 'application/pdf', extensions: ['pdf'], extract: pdfText, parse: plain }))();
