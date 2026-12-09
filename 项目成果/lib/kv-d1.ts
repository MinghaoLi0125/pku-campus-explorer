import type { KvEntry, KvKey, KvListEntry, KvStore, KvTransaction } from "./kvstore.ts";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

const CREATE_TABLE = "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)";
const GET = "SELECT v FROM kv WHERE k = ?";
const SET = "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v";
const DELETE = "DELETE FROM kv WHERE k = ?";
const LIST = "SELECT k, v FROM kv WHERE k LIKE ?";

/**
 * A tiny key-value store on top of Cloudflare D1. The real data model is
 * document style, so we keep the same key space as Deno KV and store JSON.
 */
export class D1KvStore implements KvStore {
  private readonly ready: Promise<void>;

  constructor(private readonly db: D1DatabaseLike) {
    this.ready = db.prepare(CREATE_TABLE).run().then(() => undefined);
  }

  async get<T>(key: KvKey): Promise<KvEntry<T>> {
    await this.ready;
    const row = await this.db.prepare(GET).bind(JSON.stringify(key)).first<{ v: string }>();
    return { value: row ? JSON.parse(row.v) as T : null };
  }

  async set(key: KvKey, value: unknown): Promise<void> {
    await this.ready;
    await this.db.prepare(SET).bind(JSON.stringify(key), JSON.stringify(value)).run();
  }

  async delete(key: KvKey): Promise<void> {
    await this.ready;
    await this.db.prepare(DELETE).bind(JSON.stringify(key)).run();
  }

  async *list<T>(options: { prefix: KvKey }): AsyncIterable<KvListEntry<T>> {
    await this.ready;
    const encoded = JSON.stringify(options.prefix);
    const like = options.prefix.length === 0 ? "%" : `${encoded.slice(0, -1)},%`;
    const { results = [] } = await this.db.prepare(LIST).bind(like).all<{ k: string; v: string }>();
    for (const row of results) {
      yield { key: JSON.parse(row.k) as KvKey, value: JSON.parse(row.v) as T };
    }
  }

  atomic(): KvTransaction {
    const db = this.db;
    const ready = this.ready;
    const ops: Array<
      { kind: "set"; key: KvKey; value: unknown } | { kind: "delete"; key: KvKey }
    > = [];
    const tx: KvTransaction = {
      set(key, value) {
        ops.push({ kind: "set", key, value });
        return tx;
      },
      delete(key) {
        ops.push({ kind: "delete", key });
        return tx;
      },
      async commit() {
        await ready;
        const statements = ops.map((op) =>
          op.kind === "set"
            ? db.prepare(SET).bind(JSON.stringify(op.key), JSON.stringify(op.value))
            : db.prepare(DELETE).bind(JSON.stringify(op.key))
        );
        if (statements.length) await db.batch(statements);
      },
    };
    return tx;
  }
}
