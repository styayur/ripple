import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { parseMarkdown } from '../src/documents/markdown';
import { buildCatalog, mergeFiles } from '../src/documents/catalog';
import { importFiles, safePath, limits, validateSources } from '../src/documents/import';
import { WorkspaceController } from '../src/workspace/workspace-controller';
import { restore, capture, applyView, csv, fresh } from '../src/workspace/portable';
import { VIEW_MODES } from '../src/core/graph-model';
import { FilterEngine } from '../src/core/filter-engine';

const source = (path: string, text = '', id = 'd-1') => ({ path, id, text });
const input = (path: string, text: string) => ({ path, file: new Blob([text]) });
const zip = (entries: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, strToU8(value)])));
const read = (bytes: Uint8Array) =>
  importFiles([{ path: '资料.zip', file: new Blob([new Uint8Array(bytes)]) }]);
const notes = [
  source(
    'A/笔记 1.md',
    '---\naliases: [One, 壹]\ntags: [项目]\npaid: false\n---\n# 题名\n## 新 章节\n#水文',
  ),
  source('B/文档.md', '[一](../A/笔记%201.md#新-章节) [[壹|1]] [[missing]]', 'd-2'),
];
test('YAML primitives, CJK tags, aliases and outline', () => {
  const result = parseMarkdown(notes[0]!.text);
  assert.equal(result.title, '题名');
  assert.deepEqual(result.aliases, ['One', '壹']);
  assert.deepEqual(result.tags, ['项目', '水文']);
  assert.ok(result.metadata.includes('paid false'));
  assert.equal(result.headings[1]!.anchor, '新-章节');
});
test('CommonMark references, GFM tables and strike skip links inside code', () => {
  const doc = parseMarkdown(
    'Title\n===\n\n| a | b |\n|---|---|\n| ~~test~~ | [doc][dest] |\n\n[dest]: <A file.md>\n\n\`[[code]]\`\n\n~~~\n[[block]]\n~~~',
    true,
  );
  assert.equal(doc.title, 'Title');
  assert.equal(doc.links.length, 1);
  assert.equal(doc.links[0]!.target, 'A%20file.md');
  assert.ok(doc.pieces.some((p) => p.tag === 'table') && doc.pieces.some((p) => p.tag === 's'));
});
test('untrusted HTML, scripts, images and external URLs cannot become graph relations', () => {
  const doc = parseMarkdown(
    '<script>bad()</script>\n\n![x](https://example.invalid/x) [a](https://example.invalid) [x](javascript:boom)',
    true,
  );
  assert.deepEqual(doc.links, []);
  assert.ok(!doc.pieces.some((p) => p.tag === 'script' || p.tag === 'img'));
});
test('YAML parse errors, aliases, tags and size limits fail closed', () => {
  for (const body of [
    '[',
    'x: &x [1]\ny: *x',
    'x: !!js/function test',
    'x: a\nx: b',
    '- a',
    'x: ' + 'a'.repeat(16400),
  ])
    assert.throws(() => parseMarkdown('---\n' + body + '\n---\nhello'));
});
test('directed relation IDs, mixed syntax and missing links', () => {
  const result = buildCatalog(notes);
  assert.deepEqual(result.snapshot.edges, [
    {
      id: 'd-2>d-1',
      source: 'd-2',
      target: 'd-1',
      directed: true,
      kind: 'link',
      weight: 2,
      formats: ['markdown', 'wiki'],
    },
  ]);
  assert.equal(result.refs.get('d-2')![0]!.anchor, '新-章节');
  assert.equal(result.refs.get('d-2')![2]!.issue, 'missing');
});
test('same-folder precedence, ambiguity, explicit paths and anchors', () => {
  const graph = buildCatalog([
    source('A/a.md', '[[x]] [[B/x#no]]'),
    source('A/x.md', '', 'd-2'),
    source('B/x.md', '', 'd-3'),
    source('z.md', '[[x]] [[../x]] [%](%ZZ.md)', 'd-4'),
  ]);
  assert.equal(graph.refs.get('d-1')![0]!.id, 'd-2');
  assert.equal(graph.refs.get('d-1')![1]!.issue, 'anchor');
  assert.deepEqual(
    graph.refs.get('d-4')!.map((r) => r.issue),
    ['ambiguous', 'invalid', 'missing'],
  );
});
test('identity survives title changes, incremental links resolve newly added targets', () => {
  const prev = buildCatalog(notes);
  const merged = mergeFiles(
    notes,
    new Map([
      ['B/文档.md', '# New\n[[missing]]'],
      ['missing.md', 'hello'],
    ]),
  );
  const result = buildCatalog(merged, prev);
  assert.equal(result.changed, 2);
  assert.equal(result.docs.get('d-1'), prev.docs.get('d-1'));
  assert.equal(result.docs.get('d-2')!.title, 'New');
  assert.equal(result.snapshot.edges[0]!.target, merged[2]!.id);
  assert.equal(buildCatalog(merged, result).changed, 0);
  assert.equal(prev.refs.get('d-2')![2]!.issue, 'missing');
});
test('folder and exact-path exclusions remove incident edges', () => {
  for (const excluded of ['A', 'A/笔记 1.md']) {
    const next = buildCatalog(notes, undefined, [excluded]);
    assert.equal(next.docs.size, 1);
    assert.equal(next.snapshot.edges.length, 0);
  }
});
test('path field uses source path instead of opaque ID and body remains opt-in', () => {
  const off = buildCatalog(notes);
  assert.equal(off.snapshot.nodes[0]!.content, '');
  assert.ok(new FilterEngine(off.snapshot).filter('path:笔记', 20).visibleIds.has('d-1'));
  assert.ok(!new FilterEngine(off.snapshot).filter('path:d-1', 10).visibleIds.has('d-1'));
  assert.equal(
    buildCatalog([source('b.md', 'x'.repeat(40000))], undefined, [], true).snapshot.nodes[0]!
      .content.length,
    32768,
  );
});
test('invalid identity, duplicate paths and file counts rejected', () => {
  assert.throws(() => validateSources([notes[0]!, notes[0]!]));
  assert.throws(() => validateSources([source('x.md', 'a', '../')]));
  assert.throws(() => validateSources(new Array(limits.files + 1)));
});
test('paths reject absolute, relative, controls, drive and backslash', () => {
  for (const path of [
    '/x.md',
    '../x.md',
    'a/./x.md',
    'C:/a',
    'a\\x.md',
    'a//b.md',
    'a\0.md',
    'a\n.md',
  ])
    assert.throws(() => safePath(path));
  assert.equal(safePath('目录/n\u0303.md'), '目录/ñ.md');
});
test('duplicate import, conflicting content, binary and malformed UTF-8', async () => {
  const one = input('n.md', 'one');
  assert.equal((await importFiles([one, one])).duplicates, 1);
  await assert.rejects(importFiles([one, input('n.md', 'two')]));
  await assert.rejects(importFiles([input('binary.md', '\0')]));
  await assert.rejects(importFiles([{ path: 'x.md', file: new Blob([Uint8Array.of(255)]) }]));
});
test('compressed UTF-8 paths and files, ignored non-Markdown entries', async () => {
  const result = await read(zip({ '文件/带 空格.md': '中文', 'image.jpg': 'a' }));
  assert.equal(result.files.get('文件/带 空格.md'), '中文');
  assert.equal(result.files.size, 1);
});
test('ZIP Slip and high expansion rejected without extraction', async () => {
  for (const name of ['../note.md', 'folder/../file.md', 'C:/note.md', '/file.md', 'a\\b.md'])
    await assert.rejects(read(zip({ [name]: 'bad' })));
  await assert.rejects(read(zip({ 'bomb.md': 'a'.repeat(300000) })), /expansion/);
});
test('central and local name mismatch, corrupt checksum, bad length and truncation fail', async () => {
  const bytes = zip({ 'a.md': 'content '.repeat(20) });
  const central = new DataView(bytes.buffer as ArrayBuffer).getUint32(bytes.length - 6, true);
  for (const i of [30, central + 16, central + 24]) {
    const copy = bytes.slice();
    copy[i] = copy[i]! ^ 1;
    await assert.rejects(read(copy));
  }
  await assert.rejects(read(bytes.slice(0, -1)));
});
test('workspace backup validates camera, query, selection and position', () => {
  const w = fresh('Atlas'),
    a = new WorkspaceController();
  w.sources = notes;
  a.update(buildCatalog(notes).snapshot);
  a.select('d-2');
  a.setFilter('title:题名', 30);
  a.setMode('galaxy');
  a.views.get('galaxy')!.initialized = true;
  a.views.get('galaxy')!.camera.x = 42;
  a.views.get('frontier')!.positions.get('d-2')!.pinned = true;
  const data = restore(JSON.parse(JSON.stringify(capture(w, a))));
  const b = new WorkspaceController();
  b.update(a.snapshot);
  applyView(data, b);
  assert.equal(b.mode, 'galaxy');
  assert.equal(b.views.get('galaxy')!.camera.x, 42);
  assert.ok(b.views.get('frontier')!.positions.get('d-2')!.pinned);
  assert.ok(b.selected.has('d-2'));
  assert.equal(data.query, 'title:题名');
  assert.equal(data.threshold, 30);
});
test('v1 migration allocates document identities and rejects unsupported or corrupt state', () => {
  const migrated = restore({ format: 'ripple', version: 1, name: 'old', files: notes });
  assert.equal(migrated.version, 3);
  assert.notEqual(migrated.sources[0]!.id, notes[0]!.id);
  for (const bad of [
    { version: 4 },
    { version: 3, saved: undefined },
    { index: {} },
    { selected: ['missing'] },
    { cameras: { dense: { zoom: 0 } } },
    { query: 'bad:' },
    { positions: [['x', {}]] },
    { settings: { body: 'true' } },
  ])
    assert.throws(() => restore({ ...migrated, ...bad }));
});
test('CSV quotes delimiters, line breaks and neutralizes spreadsheet formulas', () => {
  assert.equal(csv([['=1+1', ' +2', 'a,"b', 'a\nb']]), '"\'=1+1","\' +2","a,""b","a\nb"');
});
test('shortest path respects visible nodes, edge syntax and weight across views', () => {
  const c = new WorkspaceController();
  c.update(buildCatalog([...notes, source('Z.md', '[[文档]]', 'd-3')]).snapshot);
  for (const mode of VIEW_MODES) {
    c.setMode(mode);
    assert.deepEqual(c.trace('d-1', 'd-3'), ['d-1', 'd-2', 'd-3']);
  }
  c.style('tag', 2, 'wiki');
  assert.deepEqual(c.trace('d-1', 'd-3'), []);
  assert.equal(c.visible.edges.length, 1);
  c.style('type', 1, 'all');
  c.setFilter('-path:文档', 0);
  assert.deepEqual(c.trace('d-1', 'd-3'), []);
});
