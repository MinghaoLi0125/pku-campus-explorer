// deno-lint-ignore-file require-await
import type { ImageKind, ImageMeta, ImageStore, StoredImage } from "./image-store.ts";

export class MemoryImageStore implements ImageStore {
  private readonly map = new Map<string, StoredImage>();

  async put(
    id: string,
    kind: ImageKind,
    mime: string,
    bytes: Uint8Array,
    _meta: ImageMeta,
  ): Promise<void> {
    this.map.set(`${id}:${kind}`, { mime, bytes: bytes.slice() });
  }

  async get(id: string, kind: ImageKind): Promise<StoredImage | null> {
    const found = this.map.get(`${id}:${kind}`);
    return found ? { mime: found.mime, bytes: found.bytes.slice() } : null;
  }

  async delete(id: string): Promise<void> {
    this.map.delete(`${id}:full`);
    this.map.delete(`${id}:thumb`);
  }
}
