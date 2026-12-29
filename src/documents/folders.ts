import type { Workspace, Binding } from '../workspace/portable';
import type { Source, Input, Progress } from './import';
import { limits, markdown, safePath } from './import';
import { mergeFiles } from './import';
export type ReadDirectory = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
};
export async function scanFolder(root: ReadDirectory, signal: AbortSignal, progress: Progress) {
  const files: Input[] = [];
  let count = 0,
    size = 0;
  async function visit(folder: ReadDirectory, prefix: string) {
    for await (const child of folder.values()) {
      signal.throwIfAborted();
      if (++count > limits.files + 10000) throw Error('Folder limit');
      const path = safePath(prefix + '/' + child.name);
      if (child.kind === 'directory') await visit(child as ReadDirectory, path);
      else if (markdown.test(path)) {
        const file = await child.getFile();
        if (
          files.length >= limits.files ||
          file.size > limits.file ||
          (size += file.size) > limits.total
        )
          throw Error('Folder size limit');
        files.push({ path, file });
      }
      if (count % 50 === 0) progress(count, 0);
    }
  }
  await visit(root, safePath(root.name));
  signal.throwIfAborted();
  return files;
}
export type FolderSync = Pick<Binding, 'root' | 'permission'>;
export function reconcile(w: Workspace, sync: FolderSync, files: Map<string, string>) {
  const { root, permission } = sync;
  if (!root || safePath(root) !== root || root.includes('/')) throw Error('Invalid folder');
  const binding = w.bindings.find((b) => b.root === root);
  if (!binding && w.bindings.length >= 32) throw Error('Folder limit');
  const owned = new Set(binding?.members);
  const paths = new Map(w.sources.map((s) => [s.path, s]));
  const removed = w.sources.filter((s) => owned.has(s.id) && !files.has(s.path));
  const byText = new Map<string, Source | null>();
  for (const s of removed) byText.set(s.text, byText.has(s.text) ? null : s);
  const unique = new Set<string>();
  for (const [path, text] of files) {
    if (!path.startsWith(root + '/') || safePath(path) !== path) throw Error('Folder mismatch');
    const old = paths.get(path);
    if (old && !owned.has(old.id)) throw Error('Path already belongs to another import: ' + path);
    if (!old) {
      if (unique.has(text)) byText.set(text, null);
      unique.add(text);
    }
  }
  const keep = w.sources.filter((s) => !owned.has(s.id) || files.has(s.path));
  const sources = mergeFiles(keep, files);
  const members: string[] = [];
  let added = 0,
    updated = 0,
    moved = 0;
  for (const s of sources) {
    if (!files.has(s.path)) continue;
    const old = paths.get(s.path);
    if (!old) {
      const original = byText.get(s.text);
      if (original) {
        s.id = original.id;
        moved++;
      } else added++;
    } else if (old.text !== s.text) updated++;
    members.push(s.id);
  }
  const bindings = [
    ...w.bindings.filter((b) => b !== binding),
    { root, permission, members, focus: binding?.focus ?? false },
  ];
  return {
    workspace: { ...w, sources, bindings },
    diff: { added, updated, moved, removed: removed.length - moved },
  };
}
