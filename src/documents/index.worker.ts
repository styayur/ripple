import { importFiles, limits } from './import';
import type { Input } from './import';
import { buildCatalog, mergeFiles } from './catalog';
import { emptyCatalog } from './model';
import type { Catalog } from './model';
import { adapters } from './adapters';
import { analyzeGraph } from '../core/graph-algorithms';
import { restore } from '../workspace/portable';
import type { Workspace } from '../workspace/portable';
import { reconcile } from './folders';
import type { FolderSync } from './folders';
export interface Job {
  sync?: FolderSync;
  workspace: Workspace;
  previous?: Catalog;
  reuse?: boolean;
  files?: Input[];
  backup?: Blob;
  collection?: File;
}
export type Result = {
  diff?: ReturnType<typeof reconcile>['diff'];
  workspace: Workspace;
  catalog: Catalog;
  analysis: ReturnType<typeof analyzeGraph>;
};
import { readSources, diagnostic } from './exchange';
import { hybrid } from './relations';
let raw: Catalog | undefined;
let cached: Result | undefined;
async function run(job: Job) {
  if (job.reuse) {
    if (!cached || cached.workspace.id !== job.workspace.id) throw Error('Cold index');
    job.previous = raw ?? cached.catalog;
    if (job.files) job.workspace.sources = cached.workspace.sources;
  }
  const progress = (done: number, total: number) => postMessage({ done, total });
  let workspace = job.workspace;
  if (job.collection) {
    if (job.collection.size > limits.total * 6) throw Error('Collection too large');
    workspace.sources = readSources(
      new TextDecoder('utf8', { fatal: true }).decode(await job.collection.arrayBuffer()),
      /\.csv$/i.test(job.collection.name) ? 'csv' : 'json',
    );
  }
  if (job.backup) {
    if (job.backup.size > limits.total * 3) throw Error('Backup too large');
    const value = restore(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await job.backup.arrayBuffer())),
    );
    workspace = {
      ...value,
      id: crypto.randomUUID(),
      revision: 0,
      bindings: value.bindings.map((b) => ({ ...b, focus: false, permission: 'reselect' })),
    };
  }
  let duplicates = 0;
  let diff: Result['diff'];
  if (job.sync && job.files) {
    const files = job.files.length
      ? (await importFiles(job.files, progress)).files
      : new Map<string, string>();
    const result = reconcile(workspace, job.sync, files);
    diff = result.diff;
    workspace = result.workspace;
    if (
      !Object.values(diff).some(Boolean) &&
      job.previous &&
      job.workspace.bindings.some(
        (b) => b.root === job.sync!.root && b.permission === job.sync!.permission,
      )
    ) {
      postMessage({ unchanged: files.size, identical: true });
      return;
    }
  } else if (job.files) {
    const incoming = await importFiles(job.files, progress);
    const existing = new Map(workspace.sources.map((f) => [f.path, f.text]));
    duplicates = incoming.duplicates;
    for (const [path, text] of incoming.files) if (existing.get(path) === text) duplicates++;
    if (job.previous && duplicates === incoming.files.size + incoming.duplicates) {
      postMessage({ unchanged: duplicates });
      return;
    }
    workspace.sources = mergeFiles(workspace.sources, incoming.files);
  }
  const { exclude, body } = workspace.settings;
  const base = buildCatalog(
    workspace.sources,
    job.previous ?? emptyCatalog(),
    exclude,
    body,
    progress,
  );
  const catalog = hybrid(base, workspace.settings);
  const lastRaw = raw;
  raw = base;
  catalog.duplicates = duplicates;
  const same = job.reuse && lastRaw === cached?.catalog && !catalog.topologyChanged && cached;
  const analysis = same ? same.analysis : analyzeGraph(catalog.snapshot);
  cached = { workspace, catalog, analysis, ...(diff ? { diff } : {}) };
  if (same && job.files && !job.sync && catalog.affected.length < 1000) {
    const ids = new Set(catalog.affected);
    postMessage({
      patch: true,
      changed: catalog.changed,
      duplicates,
      affected: catalog.affected,
      nodes: catalog.snapshot.nodes.filter((n) => ids.has(n.id)),
      docs: catalog.affected.map((id) => catalog.docs.get(id)),
      refs: catalog.affected.map((id) => catalog.refs.get(id)),
      sources: workspace.sources.filter((s) => !catalog.docs.has(s.id) || ids.has(s.id)),
      revision: catalog.snapshot.revision,
      updatedAt: catalog.snapshot.updatedAt,
    });
  } else postMessage(cached);
}
globalThis.onmessage = (event: MessageEvent<Job | { preview: string; path: string }>) => {
  try {
    if ('preview' in event.data)
      postMessage({
        pieces: adapters.identify(event.data.path).parse(event.data.preview, true).pieces,
      });
    else
      void run(event.data).catch((error) =>
        postMessage({ error: String(error), diagnostic: diagnostic(error) }),
      );
  } catch (error) {
    postMessage({ error: String(error), diagnostic: diagnostic(error) });
  }
};
