import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeGraph,
  buildCatalog,
  checkCatalog,
  fresh,
  hybrid,
  graphJSON,
  LocalVectors,
  localProvider,
  fuse,
  modelKey,
} from '../src/index';
import { pack, unpack } from '../src/documents/transfer';
import { canReuseRelations } from '../src/documents/relations';
import { WorkspaceController } from '../src/workspace/workspace-controller';
import { recoverBackup } from '../src/workspace/portable';

const sources = [
  { id: 'd-a', path: 'A.md', text: '# Start\n[[#Start]] [[B#End]] [B](B.md) [[none]]' },
  { id: 'd-b', path: 'B.md', text: '# End\n#blue [[A]]' },
  { id: 'd-c', path: 'group/C.html', text: '<h1>Hi</h1><a href="../B.md">B</a>' },
];

test('source-only recovery drops malformed state, unknown fields and grants, never invalid sources', () => {
  const original = {
    ...fresh('Original'),
    mode: 'damaged',
    bindings: [{ root: 'unsafe' }],
    sources: sources.map((s) => ({ ...s, extra: 'discard' })),
  };
  const recovered = recoverBackup(original);
  assert.deepEqual(recovered.sources, sources);
  assert.notEqual(recovered.id, original.id);
  assert.equal(recovered.revision, 0);
  assert.deepEqual(recovered.bindings, []);
  for (const invalid of [
    { version: 17 },
    { snapshot: {} },
    { index: {} },
    { sources: [...sources, sources[0]] },
    { sources: [{ ...sources[1], path: '../bad.md' }] },
  ]) {
    assert.throws(() => recoverBackup({ ...original, ...invalid }));
  }
});
test('warm validation checks mutated sources, self anchors, immutable rows and content budgets', () => {
  const input = structuredClone(sources);
  const a = buildCatalog(input);
  input[0]!.text += '\nplain';
  const b = buildCatalog(input, a);
  assert.equal(b.topologyChanged, false);
  assert.equal(b.snapshot.edges, a.snapshot.edges);
  assert.equal(a.refs, b.refs);
  assert.equal(b.snapshot.nodes[1], a.snapshot.nodes[1]);
  assert.notEqual(a.docs.get('d-a')!.text, b.docs.get('d-a')!.text);
  input[0]!.text = input[0]!.text.replace('# Start', '# Changed');
  const c = buildCatalog(input, b);
  assert.equal(c.refs.get('d-a')![0]!.issue, 'anchor');
  assert.equal(a.refs.get('d-a')![0]!.issue, undefined);
  const indexed = buildCatalog(input, c, [], true);
  assert.deepEqual(indexed.snapshot.nodes, buildCatalog(input, undefined, [], true).snapshot.nodes);
  for (const text of ['bad\0text', '海'.repeat(710000)]) {
    input[0]!.text = text;
    assert.throws(() => buildCatalog(input, c));
  }
  input[0]!.text = 'ok';
  input[0]!.path = input[1]!.path;
  assert.throws(() => buildCatalog(input, c));
  for (const item of [a, b, c, indexed]) checkCatalog(item);
});

test('collision buckets promote, fork, shrink and preserve negative dependencies', () => {
  const root = { id: 'd-base', path: 'base.md', text: '[[note]] [[note#X]]' };
  const files = [
    root,
    ...Array.from({ length: 15 }, (_, i) => ({
      id: 'd-' + i,
      path: 'group' + i + '/note.md',
      text: '# X\n[[base]]',
    })),
  ];
  let prior = buildCatalog(files);
  const original = prior;
  for (let n = files.length - 1; n > 0; n--) {
    const items = files.slice(0, n);
    prior = buildCatalog(items, prior);
    const full = buildCatalog(items);
    assert.deepEqual(prior.refs, full.refs);
    assert.deepEqual(prior.snapshot.edges, full.snapshot.edges);
    checkCatalog(prior);
    checkCatalog(original);
  }
  assert.equal(original.refs.get(root.id)![0]!.issue, 'ambiguous');
  assert.equal(prior.refs.get(root.id)![0]!.issue, 'missing');
});

test('worker transfer preserves text, empty fields, mixed syntax, diagnostics, weights and all analysis', () => {
  const workspace = { ...fresh('Test'), sources };
  workspace.settings.weights.wiki = 5;
  const raw = buildCatalog(sources, undefined, [], true);
  const catalog = hybrid(raw, workspace.settings);
  const analysis = analyzeGraph(catalog.snapshot);
  const original = { workspace, catalog, analysis };
  const encoded = pack(original);
  const decoded = unpack(structuredClone(encoded.value, { transfer: encoded.transfer }));
  assert.deepEqual(decoded, original);
  assert.deepEqual(graphJSON(decoded.catalog), graphJSON(catalog));
  assert.deepEqual([...decoded.analysis.groups], [...analysis.groups]);
  assert.deepEqual([...decoded.analysis.importance], [...analysis.importance]);
  assert.ok(encoded.transfer.every((buffer) => !buffer.byteLength));
  checkCatalog(raw);
});

test('reusing analysis respects weighted syntax, inferred metadata, source ordering and filtering', () => {
  const a = buildCatalog(sources);
  const settings = fresh('Settings').settings;
  settings.inferred = true;
  const b = buildCatalog(
    sources.map((s, i) => (i ? s : { ...s, text: s.text + '\nplain' })),
    a,
  );
  const c = buildCatalog(
    sources.map((s, i) => (i ? s : { ...s, text: s.text + '\n#blue' })),
    b,
  );
  assert.equal(canReuseRelations(a, b, settings, settings), true);
  assert.equal(canReuseRelations(b, c, settings, settings), false);
  assert.equal(canReuseRelations(b, b, settings, { ...settings, body: true }), false);
  assert.equal(
    canReuseRelations(b, b, settings, { ...settings, weights: { ...settings.weights, wiki: 2 } }),
    false,
  );
  assert.equal(buildCatalog([...sources].reverse(), c).topologyChanged, true);
  const controller = new WorkspaceController();
  controller.update(a.snapshot);
  controller.select('d-b');
  for (const mode of ['frontier', 'dense', 'cluster', 'galaxy'] as const) {
    const positions = controller.views.get(mode)!.positions;
    controller.setMode(mode);
    controller.update(b.snapshot, controller.analysis);
    assert.equal(controller.views.get(mode)!.positions, positions);
    assert.ok(controller.selected.has('d-b'));
    controller.setFilter('title:=End', 50);
    assert.deepEqual([...controller.visible.ids], ['d-b']);
    controller.clear();
    assert.deepEqual(controller.visible.edges, b.snapshot.edges);
  }
  controller.dispose();
});

test('provider identity is checked on hits, deletions and across awaits, invalid vectors roll back', async () => {
  const provider = {
    model: 'demo',
    version: 'one',
    dimensions: 2,
    async embed(text: string) {
      if (text === 'switch') provider.version = 'two';
      if (text === 'bad') return Float32Array.of(1, Infinity);
      if (text === 'short') return Float32Array.of(1);
      return Float32Array.of(1, 0);
    },
  };
  assert.throws(() => modelKey({ ...provider, model: ' ' }));
  assert.throws(() => modelKey({ ...provider, version: '' }));
  assert.throws(() => modelKey({ ...provider, dimensions: 0 }));
  const index = new LocalVectors(provider);
  const first = new Map([['a', 'ok']]);
  await index.update(first);
  for (const bad of ['bad', 'short', 'switch']) {
    await assert.rejects(
      index.update(
        new Map<string, string | null>([
          ['a', null],
          ['b', bad],
        ]),
      ),
    );
    provider.version = 'one';
    assert.deepEqual(
      (await index.search('ok')).map((m) => m.id),
      ['a'],
    );
  }
  provider.model = 'other';
  await assert.rejects(index.update(first), /Model changed/);
  await assert.rejects(index.update(new Map([['a', null]])), /Model changed/);
  await assert.rejects(index.search('ok'), /Model changed/);
  const next = new LocalVectors(provider);
  assert.notEqual(index.version, next.version);
  assert.deepEqual(await next.search('ok'), []);
});

test('a token-hash collision keeps both chunks and selects the earliest tied offset', async () => {
  const left = 'a'.repeat(1024),
    right = 'b'.repeat(1024);
  assert.deepEqual(await localProvider.embed(left), await localProvider.embed(right));
  const index = new LocalVectors();
  await index.update(new Map([['a', left + right]]));
  await index.update(new Map([['a', right + left]]));
  assert.equal((await index.search(left))[0]!.offset, 0);
});

test('clamped Float32 cosine ties retain the first offset', async () => {
  const index = new LocalVectors({
    model: 'constant',
    version: 'one',
    dimensions: 6,
    async embed() {
      return new Float32Array(6).fill(1);
    },
  });
  await index.update(new Map([['d-a', 'A'.repeat(2048)]]));
  assert.deepEqual(await index.search('A'), [{ id: 'd-a', score: 1, offset: 0 }]);
});

test('moved chunks reuse exact vectors, searches cancel, stale writes and reads never publish', async () => {
  let calls = 0;
  const index = new LocalVectors({
    ...localProvider,
    async embed(text, signal) {
      calls++;
      return localProvider.embed(text, signal);
    },
  });
  const left = 'river'.padEnd(1024),
    right = 'rock'.padEnd(1024);
  assert.notDeepEqual(await localProvider.embed(left), await localProvider.embed(right));
  await index.update(new Map([['a', left + right]]));
  await index.update(new Map([['a', right + left]]));
  assert.equal(calls, 2);
  assert.equal((await index.search(left))[0]!.offset, 1024);
  const pending = index.update(new Map([['b', 'tide']]));
  index.clear();
  await assert.rejects(pending, /Stale/);
  const pendingSearch = index.search('tide');
  index.clear();
  await assert.rejects(pendingSearch, /Stale/);
  const many = new Map(
    Array.from({ length: 2049 }, (_, i) => ['n' + i, 'ocean ' + (i % 23)] as const),
  );
  await index.update(many);
  const stop = new AbortController();
  const result = index.search('ocean', 3, stop.signal);
  setTimeout(() => stop.abort(), 0);
  await assert.rejects(result, /abort/i);
  const all = await index.search('ocean', 50000);
  assert.equal(all.length, many.size);
  for (const k of [1, 7, 23, 999])
    assert.deepEqual(await index.search('ocean', k), all.slice(0, k));
});

test('fusion is deterministic on exact ties, weights and duplicate inputs', () => {
  const a = { id: 'a', score: 1, offset: 0 },
    b = { id: 'b', score: 1, offset: 5 };
  assert.deepEqual(fuse([b], [a], 0.5), [
    { ...a, score: 0.5 },
    { ...b, score: 0.5 },
  ]);
  assert.deepEqual(fuse([a, b], [b, a], 0.25), [a, b]);
  assert.deepEqual(fuse([a], [b], 0), [a]);
  assert.deepEqual(fuse([a], [b], 1), [b]);
  assert.throws(() => fuse([a, a], [], 0.5));
  assert.throws(() => fuse([], [{ ...b, score: NaN }]));
});
