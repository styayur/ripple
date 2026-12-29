// Text-only subset. No object execution, actions, embedded files, URLs or font programs.
const latin = new TextDecoder('windows-1252');
const unicode = new TextDecoder('utf-16be', { fatal: true });
function decode(bytes: number[]) {
  if (bytes[0] === 254 && bytes[1] === 255) return unicode.decode(Uint8Array.from(bytes.slice(2)));
  if (bytes.some((n) => n < 32 && ![9, 10, 13].includes(n)))
    throw Error('Unsupported PDF encoding');
  return latin.decode(Uint8Array.from(bytes));
}
function operators(data: Uint8Array) {
  const src = latin.decode(data);
  let active = false,
    parts: string[] = [],
    text = '',
    ops = 0;
  const token = /\s+|%[^\r\n]*|[a-zA-Z*]+|[^\s]/gy;
  for (let i = 0; i < src.length;) {
    token.lastIndex = i;
    const word = token.exec(src)![0];
    i = token.lastIndex;
    if (++ops > 500000) throw Error('PDF complexity limit');
    if (word === 'BI') throw Error('Unsupported inline PDF image');
    if (word === 'BT') {
      active = true;
      parts = [];
      continue;
    }
    if (word === 'ET') {
      active = false;
      parts = [];
      text += '\n';
      continue;
    }
    if (!active) continue;
    if (word === '(') {
      const bytes: number[] = [];
      let depth = 1;
      while (depth && i < data.length) {
        const n = data[i++]!;
        if (n === 40) depth++;
        if (n === 41 && !--depth) break;
        if (n !== 92) {
          bytes.push(n);
          continue;
        }
        const code = src[i++]!;
        if (code === '\r' || code === '\n') {
          if (code === '\r' && src[i] === '\n') i++;
          continue;
        }
        if (/[0-7]/.test(code)) {
          const seq = /^[0-7]{1,3}/.exec(src.slice(i - 1, i + 2))![0];
          i += seq.length - 1;
          bytes.push(parseInt(seq, 8) & 255);
        } else
          bytes.push(
            ({ n: 10, r: 13, t: 9, b: 8, f: 12 } as Record<string, number>)[code] ?? data[i - 1]!,
          );
      }
      if (depth) throw Error('Truncated PDF text');
      parts.push(decode(bytes));
    } else if (word === '<' && src[i] !== '<') {
      const end = src.indexOf('>', i);
      if (end < 0) throw Error('Malformed PDF text');
      const value = src.slice(i, end).replace(/\s/g, '');
      if (/[^0-9a-f]/i.test(value)) throw Error('Invalid PDF hex');
      const bytes: number[] = [];
      for (let j = 0; j < value.length; j += 2)
        bytes.push(parseInt(value.slice(j, j + 2).padEnd(2, '0'), 16));
      parts.push(decode(bytes));
      i = end + 1;
    } else if (['Tj', 'TJ', "'", '"'].includes(word)) {
      text += parts.join('') + ' ';
      parts = [];
    } else if (['Td', 'TD', 'T*', 'Tm'].includes(word)) text += '\n';
  }
  if (active) throw Error('Incomplete PDF text block');
  return text.trim();
}
export async function pdfText(bytes: Uint8Array) {
  if (bytes.length > 2097152) throw Error('PDF size limit');
  const source = latin.decode(bytes);
  if (!source.startsWith('%PDF-') || !source.slice(-1024).includes('%%EOF'))
    throw Error('Invalid PDF');
  if (/\/Encrypt\b/.test(source)) throw Error('Encrypted PDF');
  if (/\/(?:ObjStm|ToUnicode|Identity-H|Identity-V|Differences)\b/.test(source))
    throw Error('Unsupported PDF font encoding or object stream');
  const objects = new Map<string, { dict: string; stream?: Uint8Array }>();
  const header = /(\d{1,10})\s{1,16}(\d{1,5})\s{1,16}obj\b/g;
  let match;
  while ((match = header.exec(source))) {
    const start = header.lastIndex;
    const end = source.indexOf('endobj', start);
    if (end < 0 || objects.size >= 10000) throw Error('Invalid PDF object');
    const key = match[1] + ' ' + match[2];
    if (objects.has(key)) throw Error('Unsupported PDF revision');
    const object = source.slice(start, end);
    const stream = /\bstream(?:\r\n|\n|\r)/.exec(object);
    if (stream) {
      const dict = object.slice(0, stream.index);
      const size = /\/Length\s+(\d{1,9})\b(?!\s+\d+\s+R)/.exec(dict);
      if (!size) throw Error('Unsupported PDF stream length');
      const offset = start + stream.index + stream[0].length;
      const limit = offset + Number(size[1]);
      if (limit > end || !/^(\r\n?|\n)?endstream\b/.test(source.slice(limit, limit + 16)))
        throw Error('Truncated PDF stream');
      objects.set(key, { dict, stream: bytes.subarray(offset, limit) });
    } else objects.set(key, { dict: object });
    header.lastIndex = end + 6;
  }
  const pages: string[] = [];
  let remaining = 8 * 1024 ** 2,
    streams = 0;
  for (const { dict } of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(dict)) continue;
    const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(dict)?.[1];
    if (!contents) continue;
    for (const ref of contents.matchAll(/(\d{1,10})\s+(\d{1,5})\s+R/g)) {
      const item = objects.get(ref[1] + ' ' + ref[2]);
      if (!item?.stream || ++streams > 1024) throw Error('Unsupported PDF page');
      let data = item.stream;
      if (/\/Filter\b/.test(item.dict)) {
        if (!/\/Filter\s*\/FlateDecode\b/.test(item.dict))
          throw Error('Unsupported PDF compression');
        const reader = new Blob([new Uint8Array(data)])
          .stream()
          .pipeThrough(new DecompressionStream('deflate'))
          .getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if ((size += value.length) > remaining) throw Error('PDF expansion limit');
            chunks.push(value);
          }
        } finally {
          await reader.cancel();
        }
        data = new Uint8Array(size);
        let cursor = 0;
        for (const chunk of chunks) {
          data.set(chunk, cursor);
          cursor += chunk.length;
        }
      }
      if ((remaining -= data.length) < 0) throw Error('PDF expansion limit');
      pages.push(operators(data));
    }
  }
  const text = pages.filter(Boolean).join('\n\n');
  if (!text)
    throw Error('PDF has no readable text layer (scan or unsupported encoding). OCR unavailable');
  return text;
}
