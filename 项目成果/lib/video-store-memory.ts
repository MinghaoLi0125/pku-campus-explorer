// deno-lint-ignore-file require-await
import type { StoredVideo, VideoMeta, VideoStore } from "./video-store.ts";

export class MemoryVideoStore implements VideoStore {
  private readonly map = new Map<string, StoredVideo>();

  async put(id: string, mime: string, bytes: Uint8Array, _meta: VideoMeta): Promise<void> {
    this.map.set(id, { mime, bytes: bytes.slice() });
  }

  async get(id: string): Promise<StoredVideo | null> {
    const found = this.map.get(id);
    return found ? { mime: found.mime, bytes: found.bytes.slice() } : null;
  }

  async delete(id: string): Promise<void> {
    this.map.delete(id);
  }
}
