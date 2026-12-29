import { fresh, restore } from '../workspace/portable';
import type { Source } from '../documents/import';
import type { Workspace } from '../workspace/portable';

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const batchSize = 512;
const blocks = (id: string) => IDBKeyRange.bound([id], [id, []]);
// Older workspaces and small imports have one source array at the string key.
// Large collections use a header and ordered [workspace, batch] keys in the
// same store. Read the header and all batches in one consistent transaction.
async function readSources(tx: IDBTransaction, id: string): Promise<Source[]> {
  const files = tx.objectStore('sources');
  const [header, batches] = await Promise.all([
    request(files.get(id)),
    request(files.getAll(blocks(id))),
  ]);
  if (Array.isArray(header) && !batches.length) return header;
  if (
    header?.batchSize !== batchSize ||
    !Number.isSafeInteger(header.count) ||
    header.count < 1 ||
    batches.length !== Math.ceil(header.count / batchSize) ||
    batches.some(
      (batch, i) =>
        !Array.isArray(batch) || batch.length !== Math.min(batchSize, header.count - i * batchSize),
    )
  )
    throw Error('Incomplete workspace sources');
  return batches.flat();
}
interface Entry {
  batched?: boolean;
  id: string;
  name: string;
  revision: number;
}
export class LocalStore {
  private constructor(private db: IDBDatabase) {}
  static async open() {
    // Fence older writers before the first batched replacement. No eager
    // conversion, so an upgrade cannot strand a partially copied library.
    const req = indexedDB.open('ripple-markdown', 3);
    req.onupgradeneeded = () => {
      for (const name of ['list', 'state', 'sources', 'active', 'handles'])
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    const db = await Promise.race([
      request(req),
      new Promise<never>((_, reject) => {
        req.onblocked = () => {
          req.onsuccess = () => req.result.close();
          reject(Error('Close older Ripple tabs and reload to upgrade storage.'));
        };
      }),
    ]);
    db.onversionchange = () => db.close();
    return new LocalStore(db);
  }
  async list(): Promise<Entry[]> {
    return request(this.db.transaction('list').objectStore('list').getAll());
  }
  async active(): Promise<string | undefined> {
    return request(this.db.transaction('active').objectStore('active').get('id'));
  }
  async handle(id: string, root: string): Promise<FileSystemDirectoryHandle | undefined> {
    return request(this.db.transaction('handles').objectStore('handles').get([id, root]));
  }
  async remember(id: string, root: string, handle?: FileSystemDirectoryHandle) {
    const tx = this.db.transaction(['handles', 'list'], 'readwrite');
    const done = new Promise<void>((ok, fail) => {
      tx.oncomplete = () => ok();
      tx.onabort = () => fail(tx.error ?? Error('Unable to persist folder access'));
    });
    const key = [id, root];
    const list = tx.objectStore('list').get(id);
    list.onsuccess = () => {
      try {
        const store = tx.objectStore('handles');
        if (handle && list.result) store.put(handle, key);
        else store.delete(key);
      } catch {
        tx.abort();
      }
    };
    return done;
  }
  async recover(id: string) {
    const sources = await readSources(this.db.transaction('sources'), id);
    const candidate = fresh('Recovered');
    return restore({ ...candidate, sources });
  }
  async load(id: string) {
    const tx = this.db.transaction(['state', 'sources', 'list']);
    const [state, sources, entry] = await Promise.all([
      request(tx.objectStore('state').get(id)),
      readSources(tx, id),
      request(tx.objectStore('list').get(id)),
    ]);
    const w = restore({ ...state, sources });
    if (w.id !== id || entry?.revision !== w.revision || entry?.name !== w.name)
      throw Error('Invalid workspace identity');
    return w;
  }
  change(
    w: Workspace,
    action: 'save' | 'replace' | 'delete' | 'activate',
    previous?: readonly Source[],
  ) {
    return new Promise<void>((resolve, reject) => {
      const tx = this.db.transaction(
        ['list', 'state', 'sources', 'active', 'handles'],
        'readwrite',
        { durability: 'strict' },
      );
      tx.oncomplete = () => resolve();
      let failure: unknown;
      tx.onabort = () =>
        reject(
          failure ??
            tx.error ??
            Error('Workspace changed in another tab. Reopen it before saving.'),
        );
      tx.onerror = (event) => {
        failure = (event.target as IDBRequest).error ?? failure;
      };
      const list = tx.objectStore('list'),
        state = tx.objectStore('state'),
        files = tx.objectStore('sources'),
        active = tx.objectStore('active');
      const read = list.get(w.id);
      read.onsuccess = () => {
        try {
          const current: Entry | undefined = read.result;
          if ((current?.revision ?? 0) !== w.revision || (!current && action !== 'replace')) {
            tx.abort();
            return;
          }
          if (action === 'activate') {
            active.put(w.id, 'id');
            return;
          }
          if (action === 'delete') {
            list.delete(w.id);
            state.delete(w.id);
            files.delete(w.id);
            files.delete(blocks(w.id));
            tx.objectStore('handles').delete(IDBKeyRange.bound([w.id], [w.id, []]));
            const selected = active.get('id');
            selected.onsuccess = () => {
              if (selected.result === w.id) active.delete('id');
            };
            return;
          }
          const { sources, ...metadata } = w;
          metadata.revision++;
          const batched = action === 'replace' ? sources.length >= 1000 : !!current?.batched;
          list.put({ id: w.id, name: w.name, revision: metadata.revision, batched }, w.id);
          state.put(metadata, w.id);
          active.put(w.id, 'id');
          if (action === 'replace') {
            const patch = batched && current?.batched && previous?.length === sources.length;
            if (!patch) files.delete(blocks(w.id));
            if (!batched) files.put(sources, w.id);
            else {
              files.put({ batchSize, count: sources.length }, w.id);
              for (let i = 0; i < sources.length; i += batchSize) {
                const end = Math.min(sources.length, i + batchSize);
                let j = i;
                if (patch) while (j < end && previous![j] === sources[j]) j++;
                if (j < end) files.put(sources.slice(i, end), [w.id, i / batchSize]);
              }
            }
          }
        } catch (error) {
          failure = error;
          try {
            tx.abort();
          } catch {
            /* A failed transaction can already be inactive. */
          }
          reject(error);
        }
      };
    });
  }
}
