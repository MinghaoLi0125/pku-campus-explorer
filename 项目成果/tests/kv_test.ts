import {
  deletePoi,
  ensureSeed,
  getLeaderboard,
  getPoi,
  getStats,
  getUser,
  hidePoi,
  listPois,
  putPoi,
  setNickname,
} from "../lib/kv.ts";
import { MemoryKvStore } from "../lib/kv-memory.ts";
import type { Poi, SeedFile } from "../lib/types.ts";

const seed = JSON.parse(
  await Deno.readTextFile(new URL("../seed/pois.json", import.meta.url)),
) as SeedFile;

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

function eq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: ${String(actual)} != ${String(expected)}`);
  }
}

Deno.test("seed imports PKU points and category counts", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const pois = await listPois(kv);
  eq(pois.length, 25, "seed point count");
  const stats = await getStats(kv);
  eq(stats.cats.relic, 11, "relic count");
  eq(stats.cats.tree, 0, "tree count");
  eq(stats.cats.animal, 0, "animal count");
  eq(stats.cats.place, 14, "place count");
  assert(Boolean(await getPoi(kv, "boya-tower")), "Boya Tower should exist");
});

Deno.test("ensureSeed is idempotent", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  await ensureSeed(kv, seed);
  eq((await listPois(kv)).length, 25, "seed should not duplicate");
});

Deno.test("nickname and user storage", async () => {
  const kv = new MemoryKvStore();
  await setNickname(kv, "uid-1", "未名湖边的猫");
  const user = await getUser(kv, "uid-1");
  assert(Boolean(user), "user should exist");
  eq(user!.nickname, "未名湖边的猫", "nickname");
  await setNickname(kv, "uid-1", "博雅塔下的鸟");
  const updated = await getUser(kv, "uid-1");
  eq(updated!.nickname, "博雅塔下的鸟", "nickname update");
});

Deno.test("hide and delete affect listing and stats", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const before = (await getStats(kv)).total;
  await hidePoi(kv, "first-teaching-building");
  eq((await getStats(kv)).total, before - 1, "hide should reduce total");
  assert(
    !(await listPois(kv)).some((p) => p.id === "first-teaching-building"),
    "hidden point should not be listed",
  );
  await deletePoi(kv, "first-teaching-building");
  eq((await getStats(kv)).total, before - 1, "delete hidden point keeps total");
});

Deno.test("leaderboard counts only user-created active points", async () => {
  const kv = new MemoryKvStore();
  await setNickname(kv, "uid-1", "同学甲");
  const now = new Date().toISOString();
  const poi: Poi = {
    id: "test-poi",
    cat: "relic",
    name: "测试点位",
    lat: 39.9928,
    lng: 116.3055,
    desc: "测试",
    tags: [],
    meta: {},
    created_by: "uid-1",
    created_at: now,
    updated_at: now,
    cover_photo: null,
    photo_count: 0,
    status: "active",
    verified: false,
  };
  await putPoi(kv, poi);
  const rows = await getLeaderboard(kv);
  eq(rows.length, 1, "one contributor");
  eq(rows[0].total, 1, "one contribution");
  eq(rows[0].cats.relic, 1, "relic contribution");
});
