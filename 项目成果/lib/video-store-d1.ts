import type { D1DatabaseLike } from "./kv-d1.ts";
import type { StoredVideo, VideoMeta, VideoStore } from "./video-store.ts";

const CHUNK_SIZE = 512 * 1024;

const CREATE_META = `
CREATE TABLE IF NOT EXISTS video_meta (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  chunks INTEGER NOT NULL,
  created_by TEXT,
  created_at TEXT
)`;

const CREATE_CHUNKS = `
CREATE TABLE IF NOT EXISTS video_chunks (
  id TEXT NOT NULL,
  chunk INTEGER NOT NULL,
  bytes BLOB NOT NULL,
  PRIMARY KEY (id, chunk)
)`;

const UPSERT_META = `
INSERT INTO video_meta (id, mime, size, chunks, created_by, created_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  mime = excluded.mime,
  size = excluded.size,
  chunks = excluded.chunks,
  created_by = excluded.created_by,
  created_at = excluded.created_at`;

const UPSERT_CHUNK = `
INSERT INTO video_chunks (id, chunk, bytes) VALUES (?, ?, ?)
ON CONFLICT(id, chunk) DO UPDATE SET bytes = excluded.bytes`;

const GET_META = "SELECT mime, chunks FROM video_meta WHERE id = ?";
const GET_CHUNKS = "SELECT bytes FROM video_chunks WHERE id = ? ORDER BY chunk";
const DELETE_META = "DELETE FROM video_meta WHERE id = ?";
const DELETE_CHUNKS = "DELETE FROM video_chunks WHERE id = ?";

export class D1VideoStore implements VideoStore {
  private readonly ready: Promise<void>;

  constructor(private readonly db: D1DatabaseLike) {
    this.ready = Promise.all([
      db.prepare(CREATE_META).run(),
      db.prepare(CREATE_CHUNKS).run(),
    ]).then(() => undefined);
  }

  async put(id: string, mime: string, bytes: Uint8Array, meta: VideoMeta): Promise<void> {
    await this.ready;
    const chunks = Math.max(1, Math.ceil(bytes.byteLength / CHUNK_SIZE));
    const statements = [
      this.db.prepare(UPSERT_META).bind(
        id,
        mime,
        bytes.byteLength,
        chunks,
        meta.created_by,
        meta.created_at,
      ),
    ];
    for (let i = 0; i < chunks; i++) {
      const slice = bytes.slice(i * CHUNK_SIZE, Math.min(bytes.byteLength, (i + 1) * CHUNK_SIZE));
      statements.push(this.db.prepare(UPSERT_CHUNK).bind(id, i, slice));
    }
    await this.db.batch(statements);
  }

  async get(id: string): Promise<StoredVideo | null> {
    await this.ready;
    const meta = await this.db.prepare(GET_META).bind(id).first<{
      mime: string;
      chunks: number;
    }>();
    if (!meta) return null;
    const { results = [] } = await this.db.prepare(GET_CHUNKS).bind(id).all<{
      bytes: ArrayBuffer | Uint8Array | number[];
    }>();
    let total = 0;
    const parts: Uint8Array[] = [];
    for (const row of results) {
      const raw = row.bytes;
      const part = raw instanceof Uint8Array
        ? raw
        : raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : new Uint8Array(raw);
      parts.push(part);
      total += part.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return { mime: meta.mime, bytes: out };
  }

  async delete(id: string): Promise<void> {
    await this.ready;
    await this.db.batch([
      this.db.prepare(DELETE_META).bind(id),
      this.db.prepare(DELETE_CHUNKS).bind(id),
    ]);
  }
}
