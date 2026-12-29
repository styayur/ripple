import { adapters } from './adapters';
export const limits = { files: 50_000, file: 2 * 1024 ** 2, total: 64 * 1024 ** 2, links: 500_000 };
export type Source = { id: string; path: string; text: string };
export type Input = { path: string; file: Blob };
export type Progress = (done: number, total: number) => void;
export const markdown = /\.(?:md|markdown|mdown|txt|html?|pdf)$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });
export function safePath(raw: string) {
  const path = raw.normalize('NFC');
  const parts = path.split('/');
  if (
    path.length > 1024 ||
    parts.length > 64 ||
    /[\\:\p{Cc}]/u.test(path) ||
    parts.some((part) => !part || part === '.' || part === '..')
  )
    throw Error('Unsafe path');
  return path;
}

const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

// Only classic, single-disk ZIP. Nothing is extracted to the filesystem.
// Count actual output while streaming, even if a central record lies about its size.
async function* archive(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (
    end < Math.max(0, bytes.length - 65557) ||
    u32(end + 4) ||
    u16(end + 8) !== u16(end + 10) ||
    u16(end + 10) > limits.files
  )
    throw Error('Unsupported ZIP');
  let pos = u32(end + 16);
  const central = pos;
  if (pos + u32(end + 12) !== end) throw Error('Invalid ZIP directory');
  let total = 0;
  for (let i = 0; i < u16(end + 10); i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw Error('Invalid ZIP entry');
    const flags = u16(pos + 8),
      method = u16(pos + 10),
      crc = u32(pos + 16),
      size = u32(pos + 20),
      length = u32(pos + 24),
      nameLength = u16(pos + 28),
      offset = u32(pos + 42);
    const name = utf8.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    if (
      flags & ~0x80e ||
      u16(pos + 34) ||
      u32(pos + 38) >>> 28 === 10 ||
      (method !== 0 && method !== 8)
    )
      throw Error('Unsupported ZIP entry');
    pos += 46 + nameLength + u16(pos + 30) + u16(pos + 32);
    const path = safePath(name.replace(/\/$/, ''));
    const data = offset + 30 + u16(offset + 26) + u16(offset + 28);
    if (
      pos > end ||
      data + size > central ||
      u32(offset) !== 0x04034b50 ||
      u16(offset + 6) !== flags ||
      u16(offset + 8) !== method ||
      (!(flags & 8) &&
        (u32(offset + 14) !== crc || u32(offset + 18) !== size || u32(offset + 22) !== length)) ||
      u16(offset + 26) !== nameLength ||
      utf8.decode(bytes.subarray(offset + 30, offset + 30 + nameLength)) !== name
    )
      throw Error('ZIP headers disagree');
    total += length;
    if (total > limits.total || length > limits.file || length > Math.max(1, size) * 200)
      throw Error('ZIP expansion limit');
    if (name.endsWith('/') || !markdown.test(path)) continue;
    const compressed = bytes.subarray(data, data + size);
    let output: Uint8Array = compressed;
    if (method === 8) {
      const reader = new Blob([compressed])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader();
      output = new Uint8Array(length);
      let cursor = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (cursor + value.length > length) throw Error('ZIP expansion limit');
          output.set(value, cursor);
          cursor += value.length;
        }
      } finally {
        await reader.cancel();
      }
      if (cursor !== length) throw Error('Short ZIP entry');
    }
    if (output.length !== length || crc32(output) !== crc) throw Error('Corrupt ZIP entry');
    yield { path, bytes: output };
  }
  if (pos !== end) throw Error('Invalid ZIP count');
}

export async function importFiles(inputs: Input[], progress: Progress = () => {}) {
  let compressed = 0,
    expanded = 0,
    entries = 0,
    duplicates = 0;
  const files = new Map<string, string>();
  async function add(path: string, bytes: Uint8Array) {
    expanded += bytes.length;
    if (++entries > limits.files || expanded > limits.total || bytes.length > limits.file)
      throw Error('Import limit');
    let text;
    try {
      const value = adapters.identify(path).extract(bytes);
      text = typeof value === 'string' ? value : await value;
    } catch (error) {
      throw Error(path + ' · ' + String(error));
    }
    if (path.toLowerCase().endsWith('.pdf')) {
      const length = encoder.encode(text).length;
      expanded += Math.max(0, length - bytes.length);
      if (length > limits.file || expanded > limits.total) throw Error('PDF text size limit');
    }
    if (text.includes('\0')) throw Error('Binary document');
    if (files.has(path)) {
      if (files.get(path) !== text) throw Error('Conflicting files at ' + path);
      duplicates++;
    }
    files.set(path, text);
    if (entries % 100 === 0) progress(entries, 0);
  }
  if (inputs.length > limits.files) throw Error('Too many files');
  for (const input of inputs) {
    const path = safePath(input.path);
    compressed += input.file.size;
    if (compressed > limits.total) throw Error('Import limit');
    if (markdown.test(path)) {
      if (input.file.size > limits.file) throw Error('Document exceeds 2 MiB');
      await add(path, new Uint8Array(await input.file.arrayBuffer()));
    } else if (/\.zip$/i.test(path)) {
      for await (const item of archive(input.file)) await add(item.path, item.bytes);
    }
  }
  if (!files.size) throw Error('No supported documents');
  return { files, duplicates };
}

const encoder = new TextEncoder();
const scratch = new Uint8Array(8192);
export function textBytes(text: string) {
  if (typeof text !== 'string' || text.includes('\0')) throw Error('Invalid or duplicate document');
  if (text.length > limits.file) throw Error('Document size limit');
  const bytes =
    text.length <= scratch.length / 3
      ? encoder.encodeInto(text, scratch).written
      : encoder.encode(text).length;
  if (bytes > limits.file) throw Error('Document size limit');
  return bytes;
}
export function validateSources(
  items: Source[],
  known?: ReadonlyMap<string, Source & { bytes: number }>,
) {
  if (!Array.isArray(items) || items.length > limits.files) throw Error('File count limit');
  const ids = new Set(),
    paths = new Set();
  let total = 0;
  const lengths = new Uint32Array(items.length);
  let i = 0;
  for (const { path, id, text } of items) {
    if (
      typeof path !== 'string' ||
      safePath(path) !== path ||
      !markdown.test(path) ||
      paths.has(path) ||
      typeof id !== 'string' ||
      !/^d-[a-zA-Z0-9-]{1,64}$/.test(id) ||
      ids.has(id)
    )
      throw Error('Invalid or duplicate document');
    const old = known?.get(id);
    const bytes = old && old.text === text ? old.bytes : textBytes(text);
    lengths[i++] = bytes;
    if (bytes > limits.file || (total += bytes) > limits.total) throw Error('Document size limit');
    ids.add(id);
    paths.add(path);
  }
  return lengths;
}
export function mergeFiles(previous: Source[], files: Map<string, string>) {
  const map = new Map<string, Source>();
  for (const source of previous) map.set(source.path, source);
  for (const [path, text] of files)
    map.set(path, { path, text, id: map.get(path)?.id ?? 'd-' + crypto.randomUUID() });
  return [...map.values()];
}
