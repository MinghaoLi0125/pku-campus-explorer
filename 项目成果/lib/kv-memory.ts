// deno-lint-ignore-file require-await
import type { KvEntry, KvKey, KvListEntry, KvStore, KvTransaction } from "./kvstore.ts";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class MemoryKvStore implements KvStore {
  private readonly map = new Map<string, unknown>();

  async get<T>(key: KvKey): Promise<KvEntry<T>> {
    const k = JSON.stringify(key);
    return { value: this.map.has(k) ? clone(this.map.get(k) as T) : null };
  }

  async set(key: KvKey, value: unknown): Promise<void> {
    this.map.set(JSON.stringify(key), clone(value));
  }

  async delete(key: KvKey): Promise<void> {
    this.map.delete(JSON.stringify(key));
  }

  async *list<T>(options: { prefix: KvKey }): AsyncIterable<KvListEntry<T>> {
    for (const [encoded, value] of this.map) {
      const key = JSON.parse(encoded) as KvKey;
      if (key.length < options.prefix.length) continue;
      if (!options.prefix.every((part, i) => key[i] === part)) continue;
      yield { key, value: clone(value as T) };
    }
  }

  atomic(): KvTransaction {
    const map = this.map;
    const ops: Array<() => void> = [];
    const tx: KvTransaction = {
      set(key, value) {
        ops.push(() => {
          map.set(JSON.stringify(key), clone(value));
        });
        return tx;
      },
      delete(key) {
        ops.push(() => {
          map.delete(JSON.stringify(key));
        });
        return tx;
      },
      async commit() {
        for (const op of ops) op();
      },
    };
    return tx;
  }
}
