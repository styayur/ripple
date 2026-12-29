// Copy the outer map only on a write, and clone each shared bucket at most once.
export class Buckets {
  private owned = new Set<string>();
  private data: Map<string, Set<string>>;
  constructor(private base = new Map<string, Set<string>>()) {
    this.data = base;
  }
  get value() {
    return this.data;
  }
  change(key: string, id: string, add: boolean) {
    if (this.data === this.base) this.data = new Map(this.base);
    if (this.base.size && !this.owned.has(key)) {
      this.data.set(key, new Set(this.data.get(key)));
      this.owned.add(key);
    }
    const group = this.data.get(key) ?? new Set<string>();
    if (add) {
      group.add(id);
      this.data.set(key, group);
    } else {
      group.delete(id);
      if (!group.size) this.data.delete(key);
    }
  }
}
// Equality is always checked against the original text, never a hash alone.
export function fingerprint(text: string) {
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b, 33) ^ code;
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}
