export type ImageKind = "full" | "thumb";

export interface ImageMeta {
  width?: number;
  height?: number;
  created_by: string;
  created_at: string;
}

export interface StoredImage {
  mime: string;
  bytes: Uint8Array;
}

export interface ImageStore {
  put(
    id: string,
    kind: ImageKind,
    mime: string,
    bytes: Uint8Array,
    meta: ImageMeta,
  ): Promise<void>;
  get(id: string, kind: ImageKind): Promise<StoredImage | null>;
  delete(id: string): Promise<void>;
}
