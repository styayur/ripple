import { readFile, mkdir, writeFile, mkdtemp } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import ts from 'typescript';

const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));
const archive = unzipSync(await readFile('dist/ripple-core-' + version + '.zip'));
const root = resolve(await mkdtemp('reports/consumer-'));
for (const [name, bytes] of Object.entries(archive)) {
  assert.match(name, /^(?:[a-z0-9-]+\/)*[a-z0-9.-]+$/i);
  const file = resolve(root, name);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
}
const consumer = ts.createProgram([resolve(root, 'example.ts')], {
  noEmit: true,
  strict: true,
  types: [],
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
});
const diagnostics = ts.getPreEmitDiagnostics(consumer);
assert.deepEqual(
  diagnostics.map((e) => ts.flattenDiagnosticMessageText(e.messageText, '\n')),
  [],
);
for (const file of consumer.getSourceFiles())
  if (!consumer.isSourceFileDefaultLibrary(file))
    assert.ok(resolve(file.fileName).startsWith(root), file.fileName);
const output = JSON.parse(
  execFileSync(process.execPath, ['example.mjs'], { cwd: root, encoding: 'utf8' }),
);
assert.equal(output.documents.length, 2);
assert.ok(output.documents.some((d) => d.path === 'Coast/Sea.md'));
assert.ok(output.graph.relations.some((r) => r.inferred));
assert.ok(output.graph.relations.some((r) => !r.inferred));
assert.equal(output.results.length, 2);
assert.ok(output.vectorMatches.length > 0);
console.log(
  'Verified isolated Core ESM, declarations, example, move, query, graph and vector retrieval.',
);
