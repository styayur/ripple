import { build, transform } from 'esbuild';
import ts from 'typescript';
import { zipSync } from 'fflate';
import { readFile, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';

export async function coreArchive(version, parsers, notices) {
  const result = await build({
    entryPoints: ['src/index.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    metafile: true,
    write: false,
    minify: true,
  });
  for (const file of Object.keys(result.metafile.inputs)) {
    if (file.startsWith('node_modules/') && parsers.includes(file.split('/')[1])) continue;
    if (
      !/^src\/(?:index\.ts|(?:core|documents|workspace)\/[^/]+\.ts)$/.test(file) ||
      file.includes('.worker.')
    )
      throw Error('Unexpected Core dependency ' + file);
  }
  if (Object.values(result.metafile.outputs).some((output) => output.imports.length))
    throw Error('Unbundled Core dependency');
  const files = {
    'package.json': Buffer.from(
      JSON.stringify(
        {
          name: 'ripple-core',
          version,
          private: true,
          license: 'MPL-2.0',
          type: 'module',
          types: './index.d.ts',
          exports: { '.': { types: './index.d.ts', import: './index.js' } },
        },
        null,
        2,
      ) + '\n',
    ),
    'index.js': result.outputFiles[0].contents,
    'NOTICE.txt': Buffer.from(notices.join('\n\n')),
    'LICENSE.txt': await readFile('LICENSE'),
    'README.md': Buffer.from(
      '# Ripple Core ' +
        version +
        '\n\nUse Node 22+ and run `node example.mjs` in the extracted folder. Import from `./index.js`. Internal modules are not public entry points. The example only uses synthetic data. The vector provider matches hashed terms locally. No trained model is included.\n\n使用 Node 22 或以上版本，在解压目录运行 `node example.mjs`。公开入口为 `./index.js`。示例使用合成数据。内置向量提供器是本地词项哈希，不包含训练模型。\n',
    ),
  };
  const program = ts.createProgram(['src/index.ts'], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    types: [],
    skipLibCheck: true,
    rootDir: resolve('src'),
    outDir: resolve('reports/core-types'),
    declaration: true,
    emitDeclarationOnly: true,
    newLine: ts.NewLineKind.LineFeed,
  });
  const emitted = program.emit(undefined, (file, text) => {
    const name = relative(resolve('reports/core-types'), file).split(sep).join('/');
    if (name.startsWith('..') || !name.endsWith('.d.ts')) throw Error('Invalid declaration path');
    files[name] = Buffer.from(
      text.replace(
        /((?:from |import\()['"])(\.\.?(?:\/[^'"]+)?)(['"])/g,
        (_, prefix, path, quote) =>
          prefix + path + (path === '..' || path === '.' ? '/index.js' : '.js') + quote,
      ),
    );
  });
  const errors = ts.getPreEmitDiagnostics(program).concat(emitted.diagnostics);
  if (emitted.emitSkipped || errors.length)
    throw Error(errors.map((e) => ts.flattenDiagnosticMessageText(e.messageText, '\n')).join('\n'));
  const example = (await readFile('scripts/core-example.ts', 'utf8')).replace(
    '../src/index',
    './index.js',
  );
  files['example.ts'] = Buffer.from(example);
  files['example.mjs'] = Buffer.from(
    (await transform(example, { loader: 'ts', format: 'esm', target: 'es2022' })).code,
  );
  for (const name of ['document', 'node', 'relation', 'query-result', 'error']) {
    const file = 'schemas/v1/' + name + '.json';
    files[file] = await readFile(file);
  }
  await writeFile(
    'dist/ripple-core-' + version + '.zip',
    zipSync(
      Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
      { level: 6, mtime: new Date(2000, 0, 1) },
    ),
  );
}
