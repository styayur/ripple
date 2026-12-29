import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { buildCatalog, mergeFiles } from '../src/documents/catalog';
import { WorkspaceController } from '../src/workspace/workspace-controller';
import { VIEW_MODES } from '../src/core/graph-model';

const results = [];
for (const size of [32, 1000, 10000, 50000]) {
  const paths = Array.from(
    { length: size },
    (_, i) => 'group-' + Math.floor(i / 20) + '/记录-' + i + '.md',
  );
  const heap = process.memoryUsage().heapUsed;
  const items = paths.map((path, i) => {
    const offsets = [[1], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [], [1, 2, 3], [37, 113, 501]][
      i % 5
    ]!;
    const links = offsets.map((n) => '[[/' + paths[(i + n) % size] + ']]').join(' ');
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
        'water '.repeat([4, 32, 128, 256, 8][i % 5]!),
    };
  });
  const start = performance.now();
  const initial = buildCatalog(items);
  const loaded = performance.now();
  const changed = mergeFiles(items, new Map([[paths[0]!, '# New heading\n[[记录-1]]']]));
  const incremental = buildCatalog(changed, initial);
  assert.equal(incremental.changed, 1);
  const partial = performance.now();
  const repeated = buildCatalog(changed, incremental);
  assert.equal(repeated.changed, 0);
  const repeat = performance.now();
  const rebuilt = buildCatalog(changed);
  assert.deepEqual(rebuilt.snapshot.edges, incremental.snapshot.edges);
  const rebuild = performance.now();
  const c = new WorkspaceController();
  c.update(rebuilt.snapshot);
  const ready = performance.now();
  c.setFilter('Ocean', 50);
  const scored = performance.now();
  c.setFilter('Ocean', 70);
  const cached = performance.now();
  let hits = 0;
  for (let i = 0; i < 1000; i++)
    if (c.views.get('frontier')!.positions.has('d-' + (i % size))) hits++;
  const picked = performance.now();
  for (let i = 0; i < 100; i++) for (const mode of VIEW_MODES) c.setMode(mode);
  const switched = performance.now();
  c.dispose();
  assert.ok([...c.views.values()].every((v) => v.positions.size === 0));
  assert.equal(hits, 1000);
  results.push({
    size,
    edges: rebuilt.snapshot.edges.length,
    parseResolveMs: loaded - start,
    oneEditMs: partial - loaded,
    repeatMs: repeat - partial,
    fullRebuildAndCompareMs: rebuild - repeat,
    controllerMs: ready - rebuild,
    queryMs: scored - ready,
    cachedMs: cached - scored,
    positionLookup1000Ms: picked - cached,
    controllerSwitch400Ms: switched - picked,
    heapDeltaMiB: (process.memoryUsage().heapUsed - heap) / 1048576,
  });
  console.log(results.at(-1));
}
await mkdir('reports', { recursive: true });
await writeFile(
  'reports/documents.json',
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      note: 'In-memory UTF-8 source strings, 4–256 repetitions, mixed short/12-link/local/long-range/no-outgoing. No disk/Worker transfer/DOM, GC or peak GPU measurement. Single run.',
      results,
    },
    null,
    2,
  ) + '\n',
);
