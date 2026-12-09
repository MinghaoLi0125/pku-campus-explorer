import type { ImageKind, ImageMeta, ImageStore, StoredImage } from "./image-store.ts";

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export class FileImageStore implements ImageStore {
  constructor(private readonly dir = "./.data/images") {
    Deno.mkdirSync(this.dir, { recursive: true });
  }

  private path(id: string, kind: ImageKind, ext: string): string {
    if (!SAFE_ID.test(id)) throw new Error("invalid image id");
    return `${this.dir}/${id}-${kind}.${ext}`;
  }

  async put(
    id: string,
    kind: ImageKind,
    mime: string,
    bytes: Uint8Array,
    meta: ImageMeta,
  ): Promise<void> {
    await Deno.writeFile(this.path(id, kind, "bin"), bytes);
    await Deno.writeTextFile(
      this.path(id, kind, "json"),
      JSON.stringify({ mime, ...meta }),
    );
  }

  async get(id: string, kind: ImageKind): Promise<StoredImage | null> {
    try {
      const meta = JSON.parse(
        await Deno.readTextFile(this.path(id, kind, "json")),
      ) as { mime: string };
      const bytes = await Deno.readFile(this.path(id, kind, "bin"));
      return { mime: meta.mime, bytes };
    } catch {
      return null;
    }
  }

  async delete(id: string): Promise<void> {
    for (const kind of ["full", "thumb"] as ImageKind[]) {
      for (const ext of ["bin", "json"]) {
        try {
          await Deno.remove(this.path(id, kind, ext));
        } catch {
          // already gone
        }
      }
    }
  }
}
