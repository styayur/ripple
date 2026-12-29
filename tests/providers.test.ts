import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { adapters, AdapterRegistry } from '../src/documents/adapters';
import { pdfText } from '../src/documents/pdf';
import { importFiles } from '../src/documents/import';
import { buildCatalog, mergeFiles } from '../src/documents/catalog';
import {
  diagnostic,
  documents,
  graphJSON,
  queryResults,
  readSources,
  sourceCSV,
} from '../src/documents/exchange';
import { hybrid, relations } from '../src/documents/relations';
import { fresh } from '../src/workspace/portable';
import { WorkspaceController } from '../src/workspace/workspace-controller';
import { chunks, LocalVectors, localProvider, fuse } from '../src/core/semantic';

function pdf(body: string, compressed = false, extra = '') {
  const stream = compressed ? deflateSync(Buffer.from(body)) : Buffer.from(body);
  return Buffer.concat([
    Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Page /Contents 2 0 R >>\nendobj\n2 0 obj\n<< /Length ' +
        stream.length +
        (compressed ? ' /Filter /FlateDecode' : '') +
        ' >>\nstream\n',
    ),
    stream,
    Buffer.from('\nendstream\nendobj\n' + extra + '\n%%EOF'),
  ]);
}
test('plain and compressed PDF text, octal, escaped punctuation, arrays and UTF16', async () => {
  for (const compressed of [false, true]) {
    const bytes = pdf(
      'BT /F1 12 Tf (A\\040B\\(C\\)) Tj [(dog) 20 (cat)] TJ <FEFF6D77> Tj ET',
      compressed,
    );
    assert.equal(await pdfText(bytes), 'A B(C) dogcat 海');
    const result = await importFiles([
      { file: new Blob([new Uint8Array(bytes)]), path: 'abc.pdf' },
    ]);
    assert.equal(result.files.get('abc.pdf'), 'A B(C) dogcat 海');
  }
});
test('PDF errors identify scans, encryption, encoding, truncation and expansion', async () => {
  await assert.rejects(pdfText(pdf('')), /no readable text/);
  await assert.rejects(pdfText(pdf('', false, '/Encrypt 1 0 R')), /Encrypted/);
  await assert.rejects(pdfText(pdf('BT <0001> Tj ET')), /encoding/);
  await assert.rejects(pdfText(pdf('BT (bad Tj ET')), /Truncated/);
  await assert.rejects(pdfText(pdf(' '.repeat(9 * 1024 ** 2), true)), /expansion/);
  await assert.rejects(pdfText(Buffer.from('not PDF')), /Invalid PDF/);
  assert.equal(diagnostic(new Error('Encrypted PDF')).code, 'encrypted');
  assert.equal(diagnostic(new DOMException('stop', 'AbortError')).code, 'cancelled');
});
test('MIME extensions, inert HTML links and plaintext stay separate from Markdown', () => {
  const html =
    '<title>Hello &amp; World</title><script>alert(1)</script><h1>Heading</h1><img src=x><a href="b.txt">Read</a><a href="https://example.invalid">No</a>';
  const catalog = buildCatalog(
    mergeFiles(
      [],
      new Map([
        ['a.htm', html],
        ['b.txt', '# title [[a.htm]]'],
      ]),
    ),
    undefined,
    [],
    true,
  );
  assert.equal(catalog.snapshot.nodes[0]!.title, 'Hello & World');
  assert.doesNotMatch(catalog.snapshot.nodes[0]!.content, /alert/);
  assert.deepEqual(catalog.snapshot.edges[0]!.formats, ['html']);
  assert.equal(catalog.snapshot.edges.length, 1);
  assert.equal(catalog.snapshot.nodes[1]!.title, 'b');
  const plain = adapters.identify('abc', 'text/plain; charset=utf-8');
  const registry = new AdapterRegistry().register({ ...plain, extensions: ['custom'] });
  assert.equal(registry.identify('a.CUSTOM').mime, 'text/plain');
  assert.throws(() => registry.register(plain));
  assert.throws(() => registry.identify('a.exe'));
  assert.throws(() => plain.extract(new Uint8Array([255])));
});
const a = '---\ntags: [sea]\nproject: blue\n---\nred green blue water';
const sources = mergeFiles(
  [],
  new Map([
    ['A.md', a + ' [[B]] [b](B.md)'],
    ['B.md', a],
  ]),
);
test('hybrid graph retains explicit occurrences and explains every inferred result', () => {
  const raw = buildCatalog(sources, undefined, [], true);
  const settings = fresh('test').settings;
  assert.equal(hybrid(raw, settings), raw);
  settings.inferred = true;
  settings.body = true;
  settings.weights.wiki = 3;
  settings.weights.tag = 7;
  const graph = hybrid(raw, settings);
  const records = relations(graph);
  assert.deepEqual(
    records.map((e) => e.type),
    ['wiki', 'explicit', 'tag', 'metadata', 'similarity'],
  );
  assert.equal(graph.snapshot.edges[0]!.weight, 4);
  for (const r of records) {
    assert.ok(r.provenance.value && r.confidence > 0 && r.confidence <= 1 && r.explanation);
    assert.equal(r.directed, !r.inferred);
  }
  const c = new WorkspaceController();
  c.update(graph.snapshot);
  c.style('folder', 7, 'tag');
  assert.equal(c.visible.edges.length, 1);
  assert.equal(c.visible.edges[0]!.inference?.type, 'tag');
  c.style('folder', 1, 'explicit');
  assert.equal(c.visible.edges.length, 1);
  assert.ok(!c.visible.edges[0]!.inference);
  assert.equal(raw.snapshot.edges.length, 1);
});
test('JSON and source CSV roundtrip paths, formulas, line endings and quotes, rejecting invalid inputs', () => {
  const data = mergeFiles(
    [],
    new Map([
      ['=SUM(1,2).md', '\t=+"test"\r\n𠮷'],
      ['海.md', "'prefix\n\n[[missing]]"],
    ]),
  );
  const catalog = buildCatalog(data);
  assert.deepEqual(readSources(JSON.stringify(documents(catalog)), 'json'), data);
  assert.deepEqual(readSources(sourceCSV(data), 'csv'), data);
  assert.equal(readSources('path,text\r\nA.txt,"one\ntwo"', 'csv')[0]!.text, 'one\ntwo');
  for (const text of [
    'path,text\n../x.md,x',
    'id,path',
    'path,text\nA.md,"open',
    'path,text\nA.md,"a"b',
  ])
    assert.throws(() => readSources(text, 'csv'));
  assert.throws(() => readSources('[{"version":99}]', 'json'));
  const graph = JSON.stringify(graphJSON(catalog));
  assert.ok(!graph.includes('"content":'));
  assert.equal(queryResults(catalog, 'is:broken')[0]!.id, data[1]!.id);
});
test('versioned provider caches identical chunks and atomically replaces and removes rows', async () => {
  let calls = 0;
  const v = new LocalVectors({
    ...localProvider,
    async embed(text, signal) {
      calls++;
      return localProvider.embed(text, signal);
    },
  });
  assert.deepEqual(
    chunks('x', 'abc🌊def', 4).map((c) => c.text),
    ['abc', '🌊de', 'f'],
  );
  assert.throws(() => chunks('x', 'text', 0));
  const set = new Map([
    ['a', 'water salt'],
    ['b', 'river'],
  ]);
  await v.update(set);
  await v.update(set);
  assert.equal(calls, 2);
  assert.equal((await v.search('water'))[0]!.id, 'a');
  await v.update(
    new Map([
      ['a', null],
      ['b', 'water'],
    ]),
  );
  assert.equal(calls, 4);
  assert.equal((await v.search('water'))[0]!.id, 'b');
  const stopped = new AbortController();
  stopped.abort();
  await assert.rejects(v.update(set, stopped.signal), /abort/i);
  await assert.rejects(v.search('x', 2, stopped.signal), /abort/i);
  assert.equal((await v.search('water'))[0]!.id, 'b');
  const fused = fuse([{ id: 'a', score: 1, offset: 0 }], await v.search('water'), 0.8);
  assert.equal(fused[0]!.id, 'b');
  assert.ok(v.version.includes('ripple-token-hash'));
  v.clear();
  assert.deepEqual(await v.search('river'), []);
});
test('malformed provider output, capacity overflow and cancellation during embedding roll back', async () => {
  const stop = new AbortController();
  const v = new LocalVectors(
    {
      ...localProvider,
      async embed(text) {
        if (text === 'bad') return Float32Array.of(NaN);
        if (text === 'stop') stop.abort();
        return localProvider.embed(text);
      },
    },
    2,
  );
  await v.update(new Map([['x', 'safe']]));
  for (const text of ['bad', 'stop', 'x'.repeat(2049)])
    await assert.rejects(
      v.update(new Map([['x', text]]), text === 'stop' ? stop.signal : undefined),
    );
  assert.equal((await v.search('safe'))[0]!.id, 'x');
});
