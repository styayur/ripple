import { hashId } from '../core/graph-algorithms';

// A snapshot owns an array of immutable partitions. Fork only touched partitions,
// so an edited alias does not copy every lookup or keep a chain of old snapshots.
export class Table<T> {
  private readonly parts: Map<string, T>[];
  private readonly owned = new Uint8Array(128);
  constructor(base?: Table<T>) {
    this.parts = base
      ? base.parts.slice()
      : Array.from({ length: 128 }, () => new Map<string, T>());
    if (!base) this.owned.fill(1);
  }
  get(key: string) {
    return this.parts[hashId(key) & 127]!.get(key);
  }
  set(key: string, value: T | undefined) {
    const i = hashId(key) & 127;
    if (!this.owned[i]) {
      this.parts[i] = new Map(this.parts[i]);
      this.owned[i] = 1;
    }
    if (value === undefined) this.parts[i]!.delete(key);
    else this.parts[i]!.set(key, value);
  }
  *entries() {
    for (const part of this.parts) yield* part;
  }
}

// Most path/title buckets contain a single ID. Keep low fan-in rows compact and promote busy keys to sets.
export class Buckets extends Table<string | string[] | Set<string>> {
  private readonly writable = new WeakSet<Set<string>>();
  ids(key: string) {
    const value = this.get(key);
    return typeof value === 'string' ? [value] : (value ?? []);
  }
  has(key: string, id: string) {
    const value = this.get(key);
    return typeof value === 'string'
      ? value === id
      : Array.isArray(value)
        ? value.includes(id)
        : !!value?.has(id);
  }
  change(key: string, id: string, add: boolean) {
    const value = this.get(key);
    if (value === undefined) {
      if (add) this.set(key, id);
      return;
    }
    if (typeof value === 'string') {
      if (add && value !== id) {
        this.set(key, [value, id]);
      } else if (!add && value === id) this.set(key, undefined);
      return;
    }
    if (Array.isArray(value)) {
      if (value.includes(id) === add) return;
      if (add && value.length === 8) {
        const group = new Set(value);
        group.add(id);
        this.writable.add(group);
        this.set(key, group);
      } else {
        const next = add ? value.concat(id) : value.filter((item) => item !== id);
        this.set(key, next.length === 1 ? next[0] : next);
      }
      return;
    }
    if (value.has(id) === add) return;
    let group = value;
    if (!this.writable.has(value)) {
      group = new Set(value);
      this.writable.add(group);
      this.set(key, group);
    }
    if (add) group.add(id);
    else {
      group.delete(id);
      if (group.size === 1) this.set(key, group.values().next().value);
    }
  }
}
