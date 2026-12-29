import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { unzipSync } from 'fflate';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const versions = JSON.parse(await readFile('versions.json', 'utf8'));
assert.equal(pkg.version, manifest.version);
assert.equal(versions[manifest.version], manifest.minAppVersion);
assert.match(manifest.id, /^[a-z]+(?:-[a-z]+)*$/);
assert.ok(!manifest.id.includes('obsidian') && !manifest.id.endsWith('plugin'));
assert.equal(manifest.isDesktopOnly, true);
assert.ok(manifest.description.length <= 250 && manifest.description.endsWith('.'));
assert.match(manifest.version, /^\d+\.\d+\.\d+(?:-(?:rc|alpha)\.\d+)?$/);
if (process.env.RELEASE_TAG) assert.equal(process.env.RELEASE_TAG, manifest.version);
const expected = ['main.js', 'manifest.json', 'styles.css'];
const sdk = 'ripple-core-' + manifest.version + '.zip';
const archives = ['web', 'chrome'].map(
  (name) => 'ripple-' + name + '-' + manifest.version + '.zip',
);
const files = await readdir('dist');
assert.deepEqual(
  files.filter((name) => name !== 'SHA256SUMS.txt').sort(),
  [...expected, ...archives, sdk].sort(),
);
const checksums = [];
const realEvidence =
  manifest.version === '0.2.0'
    ? JSON.parse(await readFile('docs/evidence/obsidian-v0.2.json', 'utf8'))
    : undefined;
for (const name of expected) {
  const root = await readFile(name);
  const asset = await readFile(`dist/${name}`);
  assert.deepEqual(root, asset, `${name} differs from release asset`);
  assert.ok(asset.length > 20);
  if (realEvidence)
    assert.equal(
      realEvidence.assetHashes[name],
      createHash('sha256').update(asset).digest('hex'),
      `${name} differs from the real Obsidian-tested build`,
    );
  checksums.push(`${createHash('sha256').update(asset).digest('hex')}  ${name}`);
}
for (const [index, name] of archives.entries()) {
  const target = index ? 'chrome' : 'web';
  const data = await readFile('dist/' + name);
  const zip = unzipSync(data);
  const info = JSON.parse(Buffer.from(zip['build.json']).toString());
  assert.equal(info.version, manifest.version);
  if (process.env.GITHUB_SHA) assert.equal(info.commit, process.env.GITHUB_SHA);
  for (const file of [
    'index.html',
    'app.css',
    'app.js',
    'layout.js',
    'indexer.js',
    'NOTICE.txt',
    ...(index
      ? ['manifest.json', 'background.js', 'panel.html', 'panel.js']
      : ['offline.js', 'app.webmanifest']),
  ])
    assert.ok(zip[file]?.length, file);
  if (index) {
    const mv3 = JSON.parse(Buffer.from(zip['manifest.json']).toString());
    assert.equal(mv3.manifest_version, 3);
    assert.equal(mv3.version, manifest.version);
    assert.deepEqual(mv3.permissions, ['sidePanel']);
    assert.ok(!mv3.host_permissions && !mv3.content_scripts);
  }
  if (!index) assert.equal(Object.keys(zip).filter((p) => p.startsWith('schemas/v1/')).length, 5);
  for (const [file, bytes] of Object.entries(zip)) {
    if (file.startsWith('schemas/')) {
      assert.match(file, /^schemas\/v1\/(document|node|query-result|relation|error)\.json$/);
      assert.equal(target, 'web');
      assert.deepEqual(Buffer.from(bytes), await readFile(file));
    } else assert.match(file, /^[a-z0-9.-]+$/i);
    assert.deepEqual(Buffer.from(bytes), await readFile('reports/' + target + '/' + file));
    if (file.endsWith('.js')) new vm.Script(Buffer.from(bytes).toString(), { filename: file });
  }
  checksums.push(createHash('sha256').update(data).digest('hex') + '  ' + name);
}
await import('./check-boundaries.mjs');
await import('./check-core.mjs');
checksums.push(
  createHash('sha256')
    .update(await readFile('dist/' + sdk))
    .digest('hex') +
    '  ' +
    sdk,
);
const code = await readFile('dist/main.js', 'utf8');
new vm.Script(code, { filename: 'main.js' });
const externals = [...code.matchAll(/require\(["']([^"']+)["']\)/g)].map((match) => match[1]);
assert.ok(externals.length > 0 && externals.every((name) => name === 'obsidian'));
assert.ok(
  !/sourceMappingURL|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{25,}/.test(
    code,
  ),
);
await writeFile('dist/SHA256SUMS.txt', `${checksums.join('\n')}\n`);
console.log(
  `Verified ${manifest.version}: production CJS, only Obsidian external, matching assets.\n${checksums.join('\n')}`,
);
console.log('Verified self-contained bundle; no extra worker or renderer chunks required.');
