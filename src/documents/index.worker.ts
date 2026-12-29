import { importFiles, limits } from './import';
import type { Input } from './import';
import { buildCatalog, mergeFiles } from './catalog';
import { emptyCatalog } from './model';
import type { Catalog } from './model';
import { parseMarkdown } from './markdown';
import { analyzeGraph } from '../core/graph-algorithms';
import { restore } from '../workspace/portable';
import type { Workspace } from '../workspace/portable';
export interface Job {
  workspace: Workspace;
  previous?: Catalog;
  files?: Input[];
  backup?: Blob;
}
export type Result = {
  workspace: Workspace;
  catalog: Catalog;
  analysis: ReturnType<typeof analyzeGraph>;
};
async function run(job: Job) {
  const progress = (done: number, total: number) => postMessage({ done, total });
  let workspace = job.workspace;
  if (job.backup) {
    if (job.backup.size > limits.total * 3) throw Error('Backup too large');
    const value = restore(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await job.backup.arrayBuffer())),
    );
    workspace = { ...value, id: crypto.randomUUID(), revision: 0 };
  }
  let duplicates = 0;
  if (job.files) {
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
  const catalog = buildCatalog(
    workspace.sources,
    job.previous ?? emptyCatalog(),
    exclude,
    body,
    progress,
  );
  catalog.duplicates = duplicates;
  postMessage({ workspace, catalog, analysis: analyzeGraph(catalog.snapshot) });
}
globalThis.onmessage = (event: MessageEvent<Job | { preview: string }>) => {
  try {
    if ('preview' in event.data)
      postMessage({ pieces: parseMarkdown(event.data.preview, true).pieces });
    else void run(event.data).catch((error) => postMessage({ error: String(error) }));
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
