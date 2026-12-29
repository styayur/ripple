// Run with node --import tsx from the measured checkout. No app test hooks.
import assert from 'node:assert/strict';
import { openSync, writeSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerformanceObserver } from 'node:perf_hooks';
const load = (file) => import(pathToFileURL(resolve('src', file + '.ts')).href);
const { buildCatalog, mergeFiles } = await load('documents/catalog');
const { parseMarkdown } = await load('documents/markdown');
const { analyzeGraph, seedPositions } = await load('core/graph-algorithms');
const { FilterEngine } = await load('core/filter-engine');
const [output, n, repeats, structural] = process.argv.slice(2);
const size = Number(n);
const paths = Array.from(
  { length: size },
  (_, i) => 'group-' + Math.floor(i / 20) + '/记录-' + i + '.md',
);
let items = paths.map((path, i) => {
  const offsets = [[1], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [], [1, 2, 3], [37, 113, 501]][
    i % 5
  ];
  const links = offsets.map((d) => '[[/' + paths[(i + d) % size] + ']]').join(' ');
  return {
    path,
    id: 'd-' + i,
    text:
      '# ' +
      (i % 11 === 0 ? 'Ocean' : 'Note') +
      ' ' +
      i +
      '\n\n' +
      links +
      '\n\n' +
      'water '.repeat([4, 32, 128, 256, 8][i % 5]),
  };
});
const fd = openSync(output, 'wx');
const write = (record) => writeSync(fd, JSON.stringify(record) + '\n');
const gc = new PerformanceObserver((list) => {
  for (const entry of list.getEntries())
    write({ gc: entry.detail.kind, start: entry.startTime, duration: entry.duration });
});
gc.observe({ entryTypes: ['gc'] });
function measure(stage, fn, round = 0) {
  const start = performance.now(),
    value = fn(),
    end = performance.now();
  const { heapUsed, rss, arrayBuffers } = process.memoryUsage();
  write({ stage, round, start, ms: end - start, heapUsed, rss, arrayBuffers });
  return value;
}
const first = items[0];
let catalog = measure('cold', () => buildCatalog(items));
assert.equal(catalog.snapshot.edges.length, size * 3.8);
function verify() {
  const full = measure('rebuild', () => buildCatalog(items));
  for (const key of ['nodes', 'edges']) assert.deepEqual(catalog.snapshot[key], full.snapshot[key]);
  for (const key of ['docs', 'refs']) assert.deepEqual(catalog[key], full[key]);
}
function edit(stage, round, action) {
  catalog = measure(
    stage,
    () => {
      items = action();
      return buildCatalog(items, catalog);
    },
    round,
  );
}
for (let i = 0; i < Number(repeats); i++) {
  edit('edit', i, () =>
    mergeFiles(items, new Map([[first.path, '# New heading\n[[记录-1]]\n' + i]])),
  );
  assert.equal(catalog.changed, 1);
  assert.equal(catalog.snapshot.edges.length, size * 3.8);
  await new Promise(setImmediate);
}
verify();
measure('parseOnly', () => {
  for (const item of items) parseMarkdown(item.text);
});
measure('serializeSources', () => JSON.stringify(items));
measure('serializeGraph', () => JSON.stringify(catalog.snapshot));
const analysis = measure('analysis', () => analyzeGraph(catalog.snapshot));
for (const mode of ['frontier', 'dense', 'cluster', 'galaxy'])
  measure('layout-' + mode, () => seedPositions(catalog.snapshot, mode, analysis));
const engine = new FilterEngine(catalog.snapshot, catalog.snapshot, analysis.adjacency);
for (let i = 0; i < Number(repeats); i++) {
  const q = i % 2 ? 'Ocean' : 'Note';
  measure('queryMiss', () => engine.filter(q, 50), i);
  measure('queryHit', () => engine.filter(q, 70), i);
  await new Promise(setImmediate);
}
for (const stage of ['unchanged', 'rename', 'relation', 'delete']) {
  for (let i = 0; i < Number(structural); i++) {
    edit(stage, i, () => {
      const next = items.slice();
      if (stage === 'rename') next[0] = { ...next[0], path: 'moved/' + i + '.md' };
      if (stage === 'relation') next[0] = { ...next[0], text: '[[/' + paths[(i % 2) + 2] + ']]' };
      if (stage === 'delete') next.pop();
      return next;
    });
    await new Promise(setImmediate);
  }
  verify();
}
await new Promise(setImmediate);
gc.disconnect();
write({ complete: true, size, node: process.version });
closeSync(fd);
