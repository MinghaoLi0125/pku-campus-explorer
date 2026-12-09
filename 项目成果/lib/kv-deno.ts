import type { KvEntry, KvKey, KvListEntry, KvStore, KvTransaction } from "./kvstore.ts";

class DenoKvStore implements KvStore {
  constructor(private readonly kv: Deno.Kv) {}

  async get<T>(key: KvKey): Promise<KvEntry<T>> {
    const entry = await this.kv.get<T>(key);
    return { value: entry.value };
  }

  async set(key: KvKey, value: unknown): Promise<void> {
    await this.kv.set(key, value);
  }

  async delete(key: KvKey): Promise<void> {
    await this.kv.delete(key);
  }

  async *list<T>(options: { prefix: KvKey }): AsyncIterable<KvListEntry<T>> {
    for await (const entry of this.kv.list<T>({ prefix: options.prefix })) {
      yield { key: entry.key as KvKey, value: entry.value };
    }
  }

  atomic(): KvTransaction {
    const op = this.kv.atomic();
    const tx: KvTransaction = {
      set(key, value) {
        op.set(key, value);
        return tx;
      },
      delete(key) {
        op.delete(key);
        return tx;
      },
      async commit() {
        const result = await op.commit();
        if (!result.ok) throw new Error("Deno KV transaction failed");
      },
    };
    return tx;
  }
}

export async function openDenoKv(): Promise<KvStore> {
  // Deno Deploy connects to the assigned database when called with no path.
  if (Deno.env.get("DENO_DEPLOYMENT_ID") || Deno.env.get("DENO_REGION")) {
    return new DenoKvStore(await Deno.openKv());
  }
  const path = Deno.env.get("KV_PATH") ?? "./.data/kv.sqlite";
  if (path !== ":memory:") await Deno.mkdir("./.data", { recursive: true });
  return new DenoKvStore(await Deno.openKv(path));
}
