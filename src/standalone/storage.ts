import { restore } from '../workspace/portable';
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
    const req = indexedDB.open('ripple-markdown', 1);
    req.onupgradeneeded = () => {
      for (const name of ['list', 'state', 'sources', 'active']) req.result.createObjectStore(name);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new LocalStore(db);
  }
  async list(): Promise<Entry[]> {
    return request(this.db.transaction('list').objectStore('list').getAll());
  }
  async active(): Promise<string | undefined> {
    return request(this.db.transaction('active').objectStore('active').get('id'));
  }
  async load(id: string) {
    const tx = this.db.transaction(['state', 'sources']);
    const [state, sources] = await Promise.all([
      request(tx.objectStore('state').get(id)),
      request(tx.objectStore('sources').get(id)),
    ]);
    const w = restore({ ...state, sources });
    if (w.id !== id) throw Error('Invalid workspace identity');
    return w;
  }
  change(w: Workspace, action: 'save' | 'replace' | 'delete' | 'activate') {
    return new Promise<void>((resolve, reject) => {
      const tx = this.db.transaction(['list', 'state', 'sources', 'active'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error ?? Error('Workspace changed in another tab. Reopen it before saving.'));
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
