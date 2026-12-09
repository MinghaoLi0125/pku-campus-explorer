import type { ImageStore } from "./image-store.ts";
import type { VideoStore } from "./video-store.ts";
import type { KvStore } from "./kvstore.ts";
import { type Cat, CAT_LABEL, type Poi, type SeedFile, type User } from "./types.ts";

export async function ensureSeed(kv: KvStore, seed: SeedFile): Promise<void> {
  const current = await kv.get<number>(["meta", "seed_version"]);
  if ((current.value ?? 0) >= seed.version) return;

  const now = new Date().toISOString();
  const seededAt = "2026-01-01T00:00:00.000Z";

  for (const item of seed.pois) {
    const existing = await kv.get(["poi", item.id]);
    if (existing.value) continue;
    const poi: Poi = {
      id: item.id,
      cat: item.cat,
      name: item.name,
      alias: item.alias ?? [],
      lat: item.lat,
      lng: item.lng,
      desc: item.desc,
      tags: item.tags ?? [],
      meta: item.meta ?? {},
      created_by: "seed",
      created_at: seededAt,
      updated_at: seededAt,
      cover_photo: null,
      photo_count: 0,
      status: "active",
      source: item.source,
      verified: item.verified ?? false,
    };
    await kv.atomic()
      .set(["poi", poi.id], poi)
      .set(["poi_cat", poi.cat, poi.id], true)
      .commit();
  }

  await kv.set(["meta", "seed_version"], seed.version);
  if (!(await kv.get(["meta", "created_at"])).value) {
    await kv.set(["meta", "created_at"], now);
  }
  await recomputeStats(kv);
}

export async function recomputeStats(kv: KvStore): Promise<void> {
  let total = 0;
  let photos = 0;
  const cats: Record<Cat, number> = { relic: 0, tree: 0, animal: 0, place: 0 };
  for await (const entry of kv.list<Poi>({ prefix: ["poi"] })) {
    const poi = entry.value;
    if (poi.status !== "active") continue;
    total++;
    cats[poi.cat]++;
    photos += poi.photo_count ?? 0;
  }
  await kv.set(["stats", "total"], total);
  await kv.set(["stats", "photos"], photos);
  for (const cat of Object.keys(cats) as Cat[]) {
    await kv.set(["stats", "cat", cat], cats[cat]);
  }
}

export async function listPois(
  kv: KvStore,
  opts: { cat?: Cat; includeHidden?: boolean } = {},
): Promise<Poi[]> {
  const out: Poi[] = [];
  for await (const entry of kv.list<Poi>({ prefix: ["poi"] })) {
    const poi = entry.value;
    if (!opts.includeHidden && poi.status !== "active") continue;
    if (opts.cat && poi.cat !== opts.cat) continue;
    out.push(poi);
  }
  out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return out;
}

export async function getPoi(kv: KvStore, id: string): Promise<Poi | null> {
  const entry = await kv.get<Poi>(["poi", id]);
  return entry.value ?? null;
}

export async function putPoi(kv: KvStore, poi: Poi): Promise<void> {
  await kv.atomic()
    .set(["poi", poi.id], poi)
    .set(["poi_cat", poi.cat, poi.id], true)
    .commit();
}

export async function hidePoi(kv: KvStore, id: string): Promise<Poi | null> {
  const poi = await getPoi(kv, id);
  if (!poi) return null;
  poi.status = "hidden";
  poi.updated_at = new Date().toISOString();
  await kv.set(["poi", poi.id], poi);
  await recomputeStats(kv);
  return poi;
}

export async function deletePoi(
  kv: KvStore,
  id: string,
  images?: ImageStore,
  videos?: VideoStore,
): Promise<boolean> {
  const poi = await getPoi(kv, id);
  if (!poi) return false;
  if (images) {
    const photoIds = poi.photo_ids ?? (poi.cover_photo ? [poi.cover_photo] : []);
    for (const photoId of photoIds) await images.delete(photoId);
  }
  if (videos && poi.video_id) await videos.delete(poi.video_id);
  await kv.delete(["poi", id]);
  await kv.delete(["poi_cat", poi.cat, id]);
  await recomputeStats(kv);
  return true;
}

export async function getUser(kv: KvStore, uid: string): Promise<User | null> {
  const entry = await kv.get<User>(["user", uid]);
  return entry.value ?? null;
}

export async function setNickname(
  kv: KvStore,
  uid: string,
  nickname: string,
): Promise<User> {
  const now = new Date().toISOString();
  const existing = await getUser(kv, uid);
  const user: User = {
    uid,
    nickname,
    created_at: existing?.created_at ?? now,
    last_seen: now,
    hidden: existing?.hidden,
  };
  const atomic = kv.atomic();
  if (existing && existing.nickname.toLocaleLowerCase() !== nickname.toLocaleLowerCase()) {
    atomic.delete(["nickname", existing.nickname.toLocaleLowerCase()]);
  }
  await atomic
    .set(["user", uid], user)
    .set(["nickname", nickname.toLocaleLowerCase()], uid)
    .commit();
  return user;
}

export interface Stats {
  total: number;
  photos: number;
  contributors: number;
  cats: Record<Cat, number>;
  recent: Poi[];
}

export async function getStats(kv: KvStore): Promise<Stats> {
  const pois = await listPois(kv);
  const cats: Record<Cat, number> = { relic: 0, tree: 0, animal: 0, place: 0 };
  let photos = 0;
  const contributors = new Set<string>();
  for (const poi of pois) {
    cats[poi.cat]++;
    photos += poi.photo_count ?? 0;
    if (poi.created_by !== "seed") contributors.add(poi.created_by);
  }
  return {
    total: pois.length,
    photos,
    contributors: contributors.size,
    cats,
    recent: pois.slice(0, 8),
  };
}

export interface RankRow {
  uid: string;
  nickname: string;
  total: number;
  cats: Record<Cat, number>;
}

export async function getLeaderboard(kv: KvStore): Promise<RankRow[]> {
  const users = new Map<string, User>();
  for await (const entry of kv.list<User>({ prefix: ["user"] })) {
    if (entry.value && !entry.value.hidden) users.set(entry.value.uid, entry.value);
  }
  const rows = new Map<string, RankRow>();
  for (const [uid, user] of users) {
    rows.set(uid, {
      uid,
      nickname: user.nickname,
      total: 0,
      cats: { relic: 0, tree: 0, animal: 0, place: 0 },
    });
  }
  for await (const entry of kv.list<Poi>({ prefix: ["poi"] })) {
    const poi = entry.value;
    if (poi.status !== "active" || poi.created_by === "seed") continue;
    const row = rows.get(poi.created_by);
    if (!row) continue;
    row.total++;
    row.cats[poi.cat]++;
  }
  return [...rows.values()]
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || a.nickname.localeCompare(b.nickname));
}

export { CAT_LABEL };
