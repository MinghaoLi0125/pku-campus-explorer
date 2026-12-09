export interface VideoMeta {
  created_by: string;
  created_at: string;
}

export interface StoredVideo {
  mime: string;
  bytes: Uint8Array;
}

export interface VideoStore {
  put(id: string, mime: string, bytes: Uint8Array, meta: VideoMeta): Promise<void>;
  get(id: string): Promise<StoredVideo | null>;
  delete(id: string): Promise<void>;
}
