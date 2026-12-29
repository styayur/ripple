// Run against user-specified checkouts with npm ci already complete.
// The workload is the Web ZIP corpus with stored and deflated entries.
import assert from 'node:assert/strict';
import { openSync, closeSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';

const [out, rounds, ...roots] = process.argv.slice(2);
assert.ok(roots.length && Number.isSafeInteger(+rounds) && +rounds >= 1);
const fd = openSync(out, 'wx');
const log = (record) => writeSync(fd, JSON.stringify(record) + '\n');
const versions = [];
for (const root of roots) {
  const load = (name) => import(pathToFileURL(resolve(root, 'src/documents', name + '.ts')).href);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const { importFiles } = await load('import');
  const { parseMarkdown } = await load('markdown');
  versions.push({
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain', '--', 'src'),
    importFiles,
    parseMarkdown,
  });
}
const encoder = new TextEncoder(),
  decoder = new TextDecoder('utf-8', { fatal: true });
log({
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  rounds: +rounds,
  start: Date.now(),
  versions,
});
for (const size of [1000, 10000, 50000]) {
  const entries = {};
  for (let i = 0; i < size; i++) {
    const links =
      i % 17
        ? (i % 5 ? [1, 27] : [1, 2, 3, 5, 7, 8, 9, 10])
            .map((d) => '[[' + ((i + d) % size) + ']]')
            .join(' ')
        : '';
    entries['Group' + Math.floor(i / 100) + '/' + i + '.md'] = encoder.encode(
      '# Note ' + i + '\n\n' + links + '\n\n' + 'ocean '.repeat(1 + (i % 64)),
    );
  }
  const expected = new Map(Object.entries(entries).map(([key, v]) => [key, decoder.decode(v)]));
  for (const level of [0, 6]) {
    const bytes = zipSync(entries, { level, mtime: new Date(2000, 0, 1) });
    const file = new Blob([bytes]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    for (let round = 0; round < +rounds; round++) {
      for (let k = 0; k < versions.length; k++) {
        const { commit, importFiles, parseMarkdown } = versions[(k + round) % versions.length];
        const start = performance.now();
        const { files, duplicates } = await importFiles([{ path: 'test.zip', file }]);
        const imported = performance.now();
        assert.equal(files.size, size);
        assert.equal(duplicates, 0);
        assert.deepEqual(files, expected);
        let links = 0;
        const parseStart = performance.now();
        for (const text of files.values()) links += parseMarkdown(text).links.length;
        const parsed = performance.now();
        let units = 0;
        const decodeStart = performance.now();
        for (const raw of Object.values(entries)) units += decoder.decode(raw).length;
        const end = performance.now();
        log({
          size,
          commit,
          level,
          sha256,
          round,
          k,
          units,
          links,
          bytes: file.size,
          importMs: imported - start,
          parseMs: parsed - parseStart,
          decodeOnlyMs: end - decodeStart,
          memory: process.memoryUsage(),
        });
        console.log(size, level, round, commit.slice(0, 7), Math.round(imported - start));
        await new Promise(setImmediate);
      }
    }
  }
}
log({ complete: true, end: Date.now() });
closeSync(fd);
