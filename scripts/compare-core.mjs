// Compare an independent checkout of Continuity with this checkout, without browser or host APIs.
// node --import tsx scripts/compare-core.mjs /path/to/0.4.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function load(cwd) {
  const from = (file) => import(pathToFileURL(resolve(cwd, 'src', file + '.ts')).href);
  const { WorkspaceController } = await from('workspace/workspace-controller');
  return {
    checkout: execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim(),
    ...(await from('documents/catalog')),
    ...(await from('documents/relations')),
    view: new WorkspaceController(),
  };
}
assert.ok(process.argv[2], 'Provide a built Continuity worktree');
const old = await load(process.argv[2]),
  current = await load('.');
assert.notEqual(current.checkout, old.checkout);
const settings = {
  body: true,
  inferred: true,
  weights: { markdown: 3, wiki: 2, tag: 1, metadata: 2, similarity: 1 },
};
const modes = ['frontier', 'dense', 'cluster', 'galaxy'];
const report = { old: old.checkout, current: current.checkout, modes, comparisons: [] };
let sources = Array.from({ length: 10000 }, (_, i) => {
  const path = (k) => '书架-' + Math.floor(k / 13) + '/笔记-' + k + '.md';
  const next = (i + 1) % 10000;
  const refs =
    i % 31 === 0
      ? ''
      : '[[/' + path(next) + ']] [[笔记-' + next + ']] [again](/' + path(next) + '#x) [[无效]]';
  const text =
    '---\ntags: [ocean, t' +
    (i % 51) +
    ']\nsection: v' +
    (i % 8) +
    '\n---\n# Note ' +
    i +
    '\n\n## X\n' +
    refs +
    '\n\n**ocean** 海水 ' +
    (i % 85);
  return { id: 'd-row-' + i, path: path(i), text };
});
let previous;
for (const round of ['import', 'content', 'metadata', 'move', 'remove', 'weighted', 'inferred']) {
  if (round === 'content') sources[1] = { ...sources[1], text: sources[1].text + ' changed' };
  if (round === 'metadata')
    sources[1] = { ...sources[1], text: sources[1].text.replace('ocean, t1', 'sea, t2') };
  if (round === 'move') sources[1] = { ...sources[1], path: '不同/笔记-1.md' };
  if (round === 'remove') sources = sources.filter(({ id }) => id !== 'd-row-2');
  const options = { ...settings, inferred: round === 'inferred' };
  const transform = (api, base) =>
    ['weighted', 'inferred'].includes(round) ? api.hybrid(base, options) : base;
  const baseline = transform(old, old.buildCatalog(sources, undefined, [], true));
  const delta = current.buildCatalog(sources, previous, [], true);
  current.checkCatalog(delta);
  const next = transform(current, delta);
  for (const key of ['docs', 'refs']) assert.deepEqual(next[key], baseline[key]);
  for (const key of ['nodes', 'edges'])
    assert.deepEqual(next.snapshot[key], baseline.snapshot[key]);
  assert.deepEqual(current.relations(next), old.relations(baseline));
  const a = old.view,
    b = current.view;
  a.update(baseline.snapshot);
  b.update(
    next.snapshot,
    previous && !delta.topologyChanged && next === delta ? b.analysis : undefined,
  );
  previous = delta;
  const same = () => {
    assert.deepEqual(b.analysis, a.analysis);
    for (const key of ['selected', 'colors', 'route', 'views', 'mode'])
      assert.deepEqual(b[key], a[key]);
    for (const key of ['ids', 'edges', 'scores', 'emptyQuery'])
      assert.deepEqual(b.visible[key], a.visible[key]);
  };
  same();
  for (const [i, mode] of modes.entries()) {
    for (const view of [a, b]) {
      view.setMode(mode);
      view.style(
        ['folder', 'community', 'tag', 'property'][i],
        (i % 2) + 1,
        ['all', 'wiki', 'explicit', 'all'][i],
      );
      view.setFilter(['ocean', 'title:note', 'is:broken', ''][i], [53, 30, 80, 99][i]);
      view.select('d-row-1');
      view.select('d-row-2', true);
      if (i === 3) view.selectCommunity('d-row-20');
      view.trace('d-row-10', 'd-row-15');
    }
    same();
  }
  report.comparisons.push({
    round,
    documents: sources.length,
    edges: next.snapshot.edges.length,
    selected: b.selected.size,
  });
}
old.view.dispose();
current.view.dispose();
console.log(JSON.stringify(report, null, 2));
