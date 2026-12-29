import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalog, transact, checkCatalog } from '../src/documents/catalog';
import type { Source } from '../src/documents/import';
import { scoreGraph } from '../src/core/scoring';
import { parseQuery } from '../src/core/query-parser';
import { analyzeGraph } from '../src/core/graph-algorithms';

const fixtures = [
  { id: 'd-0', path: '孤.md', text: '[[桥#旧]] [[归]] [[A/同]] [[同]]' },
  { id: 'd-1', path: 'A/同.md', text: '---\naliases: [归]\n---\n# 桥\n## 旧\n[[孤]]' },
  { id: 'd-2', path: 'B/同.md', text: '[[孤]]' },
  { id: 'd-3', path: 'other.md', text: 'unrelated' },
];
test('atomic path swaps, cyclic links, stale anchors and untouched components', () => {
  const a = buildCatalog(fixtures);
  const b = transact(fixtures, a, [
    { type: 'move', id: 'd-1', path: 'B/同.md' },
    { type: 'move', id: 'd-2', path: 'A/同.md' },
  ]);
  assert.equal(b.catalog.refs.get('d-0')![2]!.id, 'd-2');
  assert.equal(b.catalog.refs.get('d-3'), a.refs.get('d-3'));
  assert.equal(b.catalog.snapshot.nodes[3], a.snapshot.nodes[3]);
  const c = transact(b.sources, b.catalog, [
    { type: 'put', source: { ...b.sources[1]!, text: '# 桥' } },
  ]);
  assert.equal(c.catalog.refs.get('d-0')![0]!.issue, 'anchor');
  assert.equal(c.catalog.refs.get('d-0')![1]!.issue, 'missing');
  assert.equal(a.refs.get('d-0')![0]!.issue, undefined);
  checkCatalog(a);
  checkCatalog(b.catalog);
  checkCatalog(c.catalog);
});
test('cancellation, conflicts, invalid YAML and exceptions leave the prior snapshot usable', () => {
  const a = buildCatalog(fixtures);
  const stop = new AbortController();
  assert.throws(
    () => buildCatalog(fixtures, a, [], false, () => stop.abort(), stop.signal),
    /abort/i,
  );
  assert.throws(() =>
    transact(fixtures, a, [
      { type: 'delete', id: 'd-2' },
      { type: 'move', id: 'd-1', path: '孤.md' },
    ]),
  );
  assert.throws(() =>
    transact(fixtures, a, [
      { type: 'put', source: { ...fixtures[1]!, text: '---\nfoo: [\n---\n' } },
    ]),
  );
  assert.throws(() =>
    buildCatalog(fixtures.slice(1), a, [], false, (n) => {
      if (n) throw Error('rollback');
    }),
  );
  checkCatalog(a);
  assert.deepEqual(buildCatalog(fixtures, a).affected, []);
});
test('300 seeded mixed transactions agree with a clean rebuild after every commit', () => {
  let state = 1729;
  const next = (n: number) => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) % n;
  const sources: Source[] = fixtures.slice();
  let a = buildCatalog(sources);
  for (let i = 0; i < 300; i++) {
    const j = next(Math.max(1, sources.length)),
      old = sources[j],
      k = next(5);
    const path = '组' + i + '/' + ['同', '桥', '归', '海🌊', 'A', 'ß', 'Ａ'][next(7)] + '.md';
    const text =
      '---\naliases: [' +
      ['归', 'x', '海🌊'][next(3)] +
      ']\n---\n# ' +
      ['桥', '旧', '孤', 'Ａ'][next(4)] +
      '\n[[孤]] [[同]] [[归#旧]] [[A]] [a](../A/同.md) [[海🌊]] ' +
      i;
    if (!old || k === 0 || sources.length < 4) sources.push({ id: 'd-x' + i, path, text });
    else if (k === 1) sources.splice(j, 1);
    else if (k === 2) sources[j] = { ...old, path };
    else if (k === 3) sources[j] = { ...old, text };
    else sources.reverse();
    const exclude = i % 9 === 0 ? ['A'] : [],
      body = i % 5 !== 0;
    const b = buildCatalog(sources, a, exclude, body),
      full = buildCatalog(sources, undefined, exclude, body);
    checkCatalog(a);
    checkCatalog(b);
    for (const key of ['nodes', 'edges'] as const)
      assert.deepEqual(b.snapshot[key], full.snapshot[key]);
    assert.deepEqual(b.docs, full.docs);
    assert.deepEqual(b.refs, full.refs);
    assert.deepEqual(analyzeGraph(b.snapshot), analyzeGraph(full.snapshot));
    assert.deepEqual(
      scoreGraph(b.snapshot, parseQuery('桥')),
      scoreGraph(full.snapshot, parseQuery('桥')),
    );
    a = b;
  }
});

import { readFileSync } from 'node:fs';
import { restore, fresh } from '../src/workspace/portable';
import { reconcile, scanFolder } from '../src/documents/folders';
import type { ReadDirectory } from '../src/documents/folders';
import { FilterEngine } from '../src/core/filter-engine';

test('restore a workspace emitted by tag 0.3.0, keeping every previous field except format version', () => {
  const legacy = JSON.parse(readFileSync('tests/legacy-workspace.json', 'utf8'));
  assert.equal(legacy.version, 2);
  const next = restore(legacy);
  assert.equal(next.version, 3);
  for (const [key, value] of Object.entries(legacy)) {
    if (key === 'settings') {
      for (const [k, v] of Object.entries(legacy.settings))
        assert.deepEqual(next.settings[k as keyof typeof next.settings], v);
    } else if (key !== 'version') assert.deepEqual(next[key as keyof typeof next], value);
  }
  assert.deepEqual(restore(JSON.parse(JSON.stringify(next))), next);
  assert.throws(() => restore({ ...next, bindings: [{ root: '..', members: [] }] }));
});
test('multi-source sync detects moves, edits and deletions within owned paths only', () => {
  const sync = { root: 'A', permission: 'granted' } as const;
  const a = reconcile(
    fresh('Source'),
    sync,
    new Map([
      ['A/a.md', 'a'],
      ['A/b.md', 'b'],
      ['A/d.md', 'remove'],
    ]),
  );
  const b = reconcile(a.workspace, { ...sync, root: 'B' }, new Map([['B/c.md', 'b']]));
  const result = reconcile(
    b.workspace,
    sync,
    new Map([
      ['A/z.md', 'a'],
      ['A/b.md', 'B'],
      ['A/add.md', 'add'],
    ]),
  );
  assert.deepEqual(result.diff, { added: 1, removed: 1, updated: 1, moved: 1 });
  assert.equal(
    result.workspace.sources.find((s) => s.path === 'A/z.md')!.id,
    a.workspace.sources[0]!.id,
  );
  assert.equal(result.workspace.sources.find((s) => s.path === 'B/c.md')!.text, 'b');
  assert.equal(reconcile(result.workspace, sync, new Map()).workspace.sources.length, 1);
  assert.throws(() => reconcile(b.workspace, sync, new Map([['B/wrong.md', 'a']])));
  assert.throws(() =>
    reconcile({ ...a.workspace, bindings: [] }, sync, new Map([['A/a.md', 'a']])),
  );
  assert.deepEqual(restore(result.workspace), result.workspace);
});
test('interrupted and revoked folder scans reject without yielding a partial snapshot', async () => {
  const stop = new AbortController();
  const handle = {
    name: 'a',
    async *values() {
      yield { kind: 'file', name: 'x.md', getFile: async () => new Blob(['x']) };
      throw Error('revoked');
    },
  } as unknown as ReadDirectory;
  await assert.rejects(
    scanFolder(handle, stop.signal, () => {}),
    /revoked/,
  );
  stop.abort();
  await assert.rejects(
    scanFolder(handle, stop.signal, () => {}),
    /abort/i,
  );
});
test('mandatory conjunction, full fields, phrases, link search and topology predicates', () => {
  const catalog = buildCatalog(
    [...fixtures, { id: 'd-4', path: 'X.md', text: '# Blue Sea\n#coast river [[Missing]]' }],
    undefined,
    [],
    true,
  );
  const engine = new FilterEngine(catalog.snapshot);
  const ids = (query: string) => [...engine.filter(query, 50).visibleIds];
  assert.deepEqual(ids('+title:"blue sea" +tag:coast +content:river'), ['d-4']);
  assert.deepEqual(ids('title:=blue'), []);
  assert.deepEqual(ids('title:="blue sea"'), ['d-4']);
  assert.deepEqual(ids('link:missing'), ['d-4']);
  assert.deepEqual(ids('is:broken'), ['d-0', 'd-4']);
  assert.deepEqual(ids('is:duplicate'), ['d-1', 'd-2']);
  assert.deepEqual(ids('is:orphan'), ['d-3', 'd-4']);
  assert.equal(catalog.refs.get('d-2')![0]!.id, 'd-0');
  assert.throws(() => ids('is:unknown'));
  assert.ok(engine.filter('link:missing', 50).scores.at(-1)!.reasons[0]!.includes('link'));
});
