import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { coreArchive } from './core-sdk.mjs';

const parsers = [
  'markdown-it',
  'entities',
  'linkify-it',
  'mdurl',
  'punycode.js',
  'uc.micro',
  'yaml',
];
const allowed = new Set([
  ...parsers,
  'three',
  'd3-force',
  'd3-dispatch',
  'd3-quadtree',
  'd3-timer',
]);
const commit =
  process.env.RIPPLE_COMMIT ??
  execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('Build requires a Git commit');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const root = 'src/standalone/';
const buffer = (data) => Buffer.from(JSON.stringify(data, null, 2) + '\n');
const notices = await Promise.all(
  [...allowed].map(async (pkg) => {
    const name = { 'punycode.js': 'LICENSE-MIT.txt', 'uc.micro': 'LICENSE.txt' }[pkg] ?? 'LICENSE';
    return pkg + '\n' + (await readFile('node_modules/' + pkg + '/' + name, 'utf8'));
  }),
);
const result = await build({
  entryPoints: {
    app: root + 'app.ts',
    layout: 'src/renderers/layout.worker.ts',
    indexer: 'src/documents/index.worker.ts',
    panel: root + 'panel.ts',
  },
  outdir: 'standalone',
  write: false,
  metafile: true,
  platform: 'browser',
  format: 'iife',
  bundle: true,
  minify: true,
  target: 'es2022',
  plugins: [
    {
      name: 'external-layout',
      setup(builder) {
        builder.onResolve({ filter: /\?worker$/ }, () => ({
          path: 'unused',
          namespace: 'external-layout',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'external-layout' }, () => ({
          contents: "export default ''",
        }));
      },
    },
  ],
});
for (const name of Object.keys(result.metafile.inputs)) {
  if (name.startsWith('node_modules/') && !allowed.has(name.split('/')[1]))
    throw Error('Unreviewed runtime dependency ' + name);
  if (/obsidian|src\/(services|adapters|ui)\//i.test(name))
    throw Error('Host code in browser bundle ' + name);
}
await writeFile('reports/standalone-inputs.json', JSON.stringify(result.metafile, null, 2));
const shared = {
  'build.json': buffer({ version, commit }),
  'NOTICE.txt': Buffer.from(notices.join('\n\n')),
  'LICENSE.txt': await readFile('LICENSE'),
};
for (const file of result.outputFiles) shared[file.path.split(/[\\/]/).at(-1)] = file.contents;
for (const name of ['mark.svg', 'app.css', 'index.html'])
  shared[name] = await readFile(root + name);
const extension = {
  ...shared,
  'manifest.json': buffer({
    manifest_version: 3,
    name: 'Ripple — Spatial Intelligence for Markdown',
    version,
    minimum_chrome_version: '114',
    description:
      'Explore local Markdown files in four graph views. Includes a workspace and side panel search.',
    permissions: ['sidePanel'],
    icons: { 128: 'icon-128.png' },
    action: { default_title: 'Open Ripple' },
    side_panel: { default_path: 'panel.html' },
    background: { service_worker: 'background.js' },
    content_security_policy: {
      extension_pages:
        "default-src 'self'; script-src 'self'; object-src 'none'; worker-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'",
    },
  }),
  'panel.html': await readFile(root + 'panel.html'),
  'background.js': await readFile(root + 'background.js'),
  'icon-128.png': await readFile('assets/icon-128.png'),
};
extension['index.html'] = Buffer.from(
  shared['index.html'].toString().replace(/<link\s+rel="manifest"[^>]*>/, ''),
);
delete shared['panel.js'];
const icons = [192, 512].map((n) => ({
  src: 'icon-' + n + '.png',
  sizes: n + 'x' + n,
  type: 'image/png',
}));
const web = {
  ...shared,
  'app.webmanifest': buffer({
    name: 'Ripple — Spatial Intelligence for Markdown',
    short_name: 'Ripple',
    start_url: './',
    scope: './',
    display: 'standalone',
    theme_color: '#10675f',
    background_color: '#fafbfa',
    icons,
  }),
};
for (const icon of icons) web[icon.src] = await readFile('assets/' + icon.src);
for (const name of ['document', 'node', 'relation', 'query-result', 'error']) {
  const path = 'schemas/v1/' + name + '.json';
  web[path] = await readFile(path);
}
const shell = Object.keys(web).sort();
const key = createHash('sha256');
for (const name of shell) key.update(web[name]);
web['offline.js'] = Buffer.from(
  'const CACHE="ripple-markdown-shell-' +
    key.digest('hex') +
    '",SHELL=' +
    JSON.stringify(shell) +
    ';\n' +
    (await readFile(root + 'offline.js', 'utf8')),
);
for (const [target, files] of [
  ['web', web],
  ['chrome', extension],
]) {
  const dir = 'reports/' + target;
  await mkdir(dir, { recursive: true });
  const archive = {};
  for (const file of Object.keys(files).sort()) {
    archive[file] = files[file];
    if (file.startsWith('schemas/v1/')) await mkdir(dir + '/schemas/v1', { recursive: true });
    await writeFile(dir + '/' + file, files[file]);
  }
  await writeFile(
    'dist/ripple-' + target + '-' + version + '.zip',
    zipSync(archive, { level: 6, mtime: new Date(2000, 0, 1) }),
  );
}
await coreArchive(version, parsers, notices.slice(0, parsers.length));
console.log('Web, Chrome MV3 and Core ready', version, commit);
