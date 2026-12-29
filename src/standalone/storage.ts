import { fresh, restore } from '../workspace/portable';
import type { Workspace } from '../workspace/portable';

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
interface Entry {
  id: string;
  name: string;
  revision: number;
}
export class LocalStore {
  private constructor(private db: IDBDatabase) {}
  static async open() {
    const req = indexedDB.open('ripple-markdown', 2);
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
    const sources = await request(this.db.transaction('sources').objectStore('sources').get(id));
    const candidate = fresh('Recovered');
    return restore({ ...candidate, sources });
  }
  async load(id: string) {
    const tx = this.db.transaction(['state', 'sources', 'list']);
    const [state, sources, entry] = await Promise.all([
      request(tx.objectStore('state').get(id)),
      request(tx.objectStore('sources').get(id)),
      request(tx.objectStore('list').get(id)),
    ]);
    const w = restore({ ...state, sources });
    if (w.id !== id || entry?.revision !== w.revision || entry?.name !== w.name)
      throw Error('Invalid workspace identity');
    return w;
  }
  change(w: Workspace, action: 'save' | 'replace' | 'delete' | 'activate') {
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
            tx.objectStore('handles').delete(IDBKeyRange.bound([w.id], [w.id, []]));
            const selected = active.get('id');
            selected.onsuccess = () => {
              if (selected.result === w.id) active.delete('id');
            };
            return;
          }
          const { sources, ...metadata } = w;
          metadata.revision++;
          list.put({ id: w.id, name: w.name, revision: metadata.revision }, w.id);
          state.put(metadata, w.id);
          active.put(w.id, 'id');
          if (action === 'replace') files.put(sources, w.id);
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
