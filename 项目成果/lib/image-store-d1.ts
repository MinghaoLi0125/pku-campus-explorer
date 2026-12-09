import type { D1DatabaseLike } from "./kv-d1.ts";
import type { ImageKind, ImageMeta, ImageStore, StoredImage } from "./image-store.ts";

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS images (
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  width INTEGER,
  height INTEGER,
  created_by TEXT,
  created_at TEXT,
  PRIMARY KEY (id, kind)
)`;

const UPSERT = `
INSERT INTO images (id, kind, mime, bytes, width, height, created_by, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id, kind) DO UPDATE SET
  mime = excluded.mime,
  bytes = excluded.bytes,
  width = excluded.width,
  height = excluded.height,
  created_by = excluded.created_by,
  created_at = excluded.created_at`;

const SELECT = "SELECT mime, bytes FROM images WHERE id = ? AND kind = ?";
const DELETE = "DELETE FROM images WHERE id = ?";

export class D1ImageStore implements ImageStore {
  private readonly ready: Promise<void>;

  constructor(private readonly db: D1DatabaseLike) {
    this.ready = db.prepare(CREATE_TABLE).run().then(() => undefined);
  }

  async put(
    id: string,
    kind: ImageKind,
    mime: string,
    bytes: Uint8Array,
    meta: ImageMeta,
  ): Promise<void> {
    await this.ready;
    await this.db.prepare(UPSERT).bind(
      id,
      kind,
      mime,
      bytes,
      meta.width ?? null,
      meta.height ?? null,
      meta.created_by,
      meta.created_at,
    ).run();
  }

  async get(id: string, kind: ImageKind): Promise<StoredImage | null> {
    await this.ready;
    const row = await this.db.prepare(SELECT).bind(id, kind).first<{
      mime: string;
      bytes: ArrayBuffer | Uint8Array | number[];
    }>();
    if (!row) return null;
    const raw = row.bytes;
    const bytes = raw instanceof Uint8Array
      ? raw
      : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : new Uint8Array(raw);
    return { mime: row.mime, bytes };
  }

  async delete(id: string): Promise<void> {
    await this.ready;
    await this.db.prepare(DELETE).bind(id).run();
  }
}
