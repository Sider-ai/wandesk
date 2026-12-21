type KV = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
const kv = () => (globalThis as typeof globalThis & { wandesk?: { kv?: KV } }).wandesk?.kv;

// KV is scoped to this account and app. Read once before opening files.
// Keep writes ordered so an older snapshot cannot replace a newer list.
export function recentList<T extends object>(key: string) {
  let entries: T[] = [];
  let pending = Promise.resolve<unknown>(undefined);
  return {
    async load() {
      const list = await kv()?.get(key).catch(console.warn);
      entries = Array.isArray(list) ? list.filter(item => item && typeof item === 'object') : [];
    },
    read: () => entries.slice(),
    write(list: T[]) {
      entries = list;
      pending = pending.then(() => kv()?.set(key, list)).catch(console.warn);
      return pending;
    },
  };
}
