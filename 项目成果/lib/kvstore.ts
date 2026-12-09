export type KvKey = string[];

export interface KvEntry<T> {
  value: T | null;
}

export interface KvListEntry<T> {
  key: KvKey;
  value: T;
}

export interface KvTransaction {
  set(key: KvKey, value: unknown): KvTransaction;
  delete(key: KvKey): KvTransaction;
  commit(): Promise<void>;
}

/**
 * The small subset of Deno KV / Cloudflare D1-backed KV that this project uses.
 * Keeping business code on this interface lets the same logic run on Deno
 * locally, in tests, and on Cloudflare Pages.
 */
export interface KvStore {
  get<T>(key: KvKey): Promise<KvEntry<T>>;
  set(key: KvKey, value: unknown): Promise<void>;
  delete(key: KvKey): Promise<void>;
  list<T>(options: { prefix: KvKey }): AsyncIterable<KvListEntry<T>>;
  atomic(): KvTransaction;
}
