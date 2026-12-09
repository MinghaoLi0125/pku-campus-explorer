export type Cat = "relic" | "tree" | "animal" | "place";

export interface SeedPoi {
  id: string;
  cat: Cat;
  name: string;
  alias?: string[];
  lat: number;
  lng: number;
  desc: string;
  tags?: string[];
  meta?: Record<string, unknown>;
  source?: string;
  verified?: boolean;
}

export interface SeedFile {
  version: number;
  pois: SeedPoi[];
}

export interface Poi {
  id: string;
  cat: Cat;
  name: string;
  alias?: string[];
  lat: number;
  lng: number;
  desc: string;
  tags: string[];
  meta: Record<string, unknown>;
  created_by: string;
  created_at: string;
  updated_at: string;
  cover_photo: string | null;
  photo_count: number;
  photo_ids?: string[];
  video_id?: string;
  video_mime?: string;
  video_size?: number;
  status: "active" | "hidden";
  source?: string;
  verified?: boolean;
  embedding?: number[];
}

export interface User {
  uid: string;
  nickname: string;
  created_at: string;
  last_seen: string;
  hidden?: boolean;
}

export interface PoiSummary {
  id: string;
  cat: Cat;
  name: string;
  lat: number;
  lng: number;
  desc: string;
  tags: string[];
  cover: string | null;
  photo_count: number;
  verified: boolean;
}

export const CAT_LABEL: Record<Cat, string> = {
  relic: "文物 / 历史建筑",
  tree: "古树 / 名木 / 花卉",
  animal: "动物",
  place: "生活便利",
};

export const CAT_CHAR: Record<Cat, string> = {
  relic: "文",
  tree: "树",
  animal: "动",
  place: "生",
};

export function isCat(v: string): v is Cat {
  return v === "relic" || v === "tree" || v === "animal" || v === "place";
}
