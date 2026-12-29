import ts from 'typescript';
import { readFile, readdir } from 'node:fs/promises';
import { posix } from 'node:path';
import assert from 'node:assert/strict';

// The TypeScript compiler also checks these roots without ambient SDK types.
// Inspect resolved runtime edges independently of tree shaking.
const graph = new Map();
for (const entry of await readdir('src', { recursive: true })) {
  const file = 'src/' + entry.replaceAll('\\', '/');
  if (!file.endsWith('.ts') || file.endsWith('.d.ts')) continue;
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest);
  const edges = [];
  for (const declaration of source.statements) {
    if (!ts.isImportDeclaration(declaration) && !ts.isExportDeclaration(declaration)) continue;
    if (!declaration.moduleSpecifier) continue;
    const spec = declaration.moduleSpecifier.text;
    const inner =
      /^src\/(core\/|documents\/|workspace\/(?:portable|workspace-controller)|index\.ts)/.test(
        file,
      );
    if (inner)
      assert.ok(
        !['obsidian', 'three', 'd3-force'].includes(spec) && !spec.startsWith('node:'),
        file + ' -> ' + spec,
      );
    if (!spec.startsWith('.')) continue;
    const name = posix.join(posix.dirname(file), spec.split('?')[0]);
    const dependency = name.endsWith('.ts') ? name : name + '.ts';
    if (inner)
      assert.ok(
        !/^src\/(?:adapters|renderers|services|standalone|ui)\//.test(dependency),
        file + ' -> ' + dependency,
      );
    if (file.startsWith('src/core/'))
      assert.ok(dependency.startsWith('src/core/'), file + ' -> ' + dependency);
    if (!declaration.isTypeOnly && !declaration.importClause?.isTypeOnly) edges.push(dependency);
  }
  graph.set(file, edges);
}
const completed = new Set();
function walk(file, stack) {
  if (completed.has(file)) return;
  assert.ok(!stack.includes(file), 'Runtime cycle ' + [...stack, file].join(' -> '));
  assert.ok(graph.has(file), 'Unresolved runtime dependency ' + file);
  for (const child of graph.get(file)) walk(child, [...stack, file]);
  completed.add(file);
}
for (const file of graph.keys()) walk(file, []);
console.log(
  'Checked ' + completed.size + ' TypeScript modules for runtime cycles and host imports.',
);
