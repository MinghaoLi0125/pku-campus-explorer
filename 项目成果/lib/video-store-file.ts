import type { StoredVideo, VideoMeta, VideoStore } from "./video-store.ts";

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export class FileVideoStore implements VideoStore {
  constructor(private readonly dir = "./.data/videos") {
    Deno.mkdirSync(this.dir, { recursive: true });
  }

  private path(id: string, ext: string): string {
    if (!SAFE_ID.test(id)) throw new Error("invalid video id");
    return `${this.dir}/${id}.${ext}`;
  }

  async put(id: string, mime: string, bytes: Uint8Array, meta: VideoMeta): Promise<void> {
    await Deno.writeFile(this.path(id, "bin"), bytes);
    await Deno.writeTextFile(this.path(id, "json"), JSON.stringify({ mime, ...meta }));
  }

  async get(id: string): Promise<StoredVideo | null> {
    try {
      const meta = JSON.parse(await Deno.readTextFile(this.path(id, "json"))) as {
        mime: string;
      };
      const bytes = await Deno.readFile(this.path(id, "bin"));
      return { mime: meta.mime, bytes };
    } catch {
      return null;
    }
  }

  async delete(id: string): Promise<void> {
    for (const ext of ["bin", "json"]) {
      try {
        await Deno.remove(this.path(id, ext));
      } catch {
        // already gone
      }
    }
  }
}
