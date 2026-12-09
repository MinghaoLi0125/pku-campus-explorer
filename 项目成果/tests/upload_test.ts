import { MemoryImageStore } from "../lib/image-store-memory.ts";
import { MemoryVideoStore } from "../lib/video-store-memory.ts";
import { deletePoi, ensureSeed, getStats } from "../lib/kv.ts";
import { MemoryKvStore } from "../lib/kv-memory.ts";
import { checkUploadRate, UPLOADS_PER_DAY } from "../lib/rate.ts";
import type { SeedFile } from "../lib/types.ts";
import { addPhotoToPoi, createPoiFromUpload, MAX_IMAGE_BYTES, UploadError } from "../lib/upload.ts";

const seed = JSON.parse(
  await Deno.readTextFile(new URL("../seed/pois.json", import.meta.url)),
) as SeedFile;

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

function pngBytes(): Uint8Array {
  const raw = atob(PNG_BASE64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

function eq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: ${String(actual)} != ${String(expected)}`);
  }
}

function uploadForm(meta: Record<string, unknown>, bytes = pngBytes()): FormData {
  const form = new FormData();
  form.set("meta", JSON.stringify(meta));
  const body = bytes.slice().buffer as ArrayBuffer;
  form.set("image", new File([body], "photo.png", { type: "image/png" }));
  form.set("thumb", new File([body], "thumb.png", { type: "image/png" }));
  return form;
}

Deno.test("create POI from upload stores image and updates stats", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const form = uploadForm({
    cat: "relic",
    name: "测试石雕",
    desc: "单元测试点位",
    tags: ["测试", "石雕"],
    lat: 39.9928,
    lng: 116.3055,
    meta: { type: "石雕" },
    width: 1,
    height: 1,
  });

  const { poi, photoId } = await createPoiFromUpload({
    kv,
    images,
    videos,
    uid: "uid-1",
    form,
    now: "2026-11-30T10:00:00.000Z",
  });

  eq(poi.photo_count, 1, "photo count");
  eq(poi.cover_photo, photoId, "cover photo");
  eq(poi.photo_ids?.length, 1, "photo ids");
  assert(Boolean(await images.get(photoId, "full")), "full image stored");
  assert(Boolean(await images.get(photoId, "thumb")), "thumb image stored");
  const stats = await getStats(kv);
  eq(stats.total, 26, "POI count");
  eq(stats.photos, 1, "photo count");
});

Deno.test("add photo to existing POI increments count", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const first = await createPoiFromUpload({
    kv,
    images,
    videos,
    uid: "uid-1",
    form: uploadForm({ cat: "place", name: "测试自习点", lat: 39.9928, lng: 116.3055 }),
    now: "2026-11-30T10:00:00.000Z",
  });

  const second = await addPhotoToPoi({
    kv,
    images,
    videos,
    uid: "uid-2",
    poiId: first.poi.id,
    form: uploadForm({}),
    now: "2026-11-30T10:01:00.000Z",
  });

  eq(second.poi.photo_count, 2, "photo count after add");
  eq(second.poi.photo_ids?.length, 2, "photo ids after add");
  eq((await getStats(kv)).photos, 2, "stats photos");
});

Deno.test("upload validation rejects bad category, location and size", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();

  const badCat = uploadForm({ cat: "food", name: "x", lat: 39.9928, lng: 116.3055 });
  try {
    await createPoiFromUpload({ kv, images, videos, uid: "u", form: badCat });
    throw new Error("should have rejected category");
  } catch (err) {
    assert(err instanceof UploadError && err.status === 400, "bad category status");
  }

  const badPlace = uploadForm({ cat: "relic", name: "x", lat: 39.9, lng: 116.4 });
  try {
    await createPoiFromUpload({ kv, images, videos, uid: "u", form: badPlace });
    throw new Error("should have rejected location");
  } catch (err) {
    assert(err instanceof UploadError && err.status === 400, "bad location status");
  }

  const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
  big.set(pngBytes());
  const tooBig = uploadForm({ cat: "relic", name: "x", lat: 39.9928, lng: 116.3055 }, big);
  try {
    await createPoiFromUpload({ kv, images, videos, uid: "u", form: tooBig });
    throw new Error("should have rejected size");
  } catch (err) {
    assert(err instanceof UploadError && err.status === 400, "too big status");
  }
});

Deno.test("upload rate limit works", async () => {
  const kv = new MemoryKvStore();
  const base = new Date("2026-11-30T10:00:00.000Z").getTime();
  for (let i = 0; i < UPLOADS_PER_DAY; i++) {
    const now = new Date(base + i * 60_000);
    const r = await checkUploadRate(kv, "uid-1", "iphash", now);
    assert(r.ok, `upload ${i + 1} should be allowed`);
  }
  const blocked = await checkUploadRate(
    kv,
    "uid-1",
    "iphash",
    new Date(base + UPLOADS_PER_DAY * 60_000),
  );
  assert(!blocked.ok, "31st upload should be blocked");
});

Deno.test("delete POI also deletes images", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const { poi, photoId } = await createPoiFromUpload({
    kv,
    images,
    videos,
    uid: "uid-1",
    form: uploadForm({ cat: "tree", name: "测试古树", lat: 39.9928, lng: 116.3055 }),
  });
  assert(Boolean(await images.get(photoId, "full")), "image exists before delete");
  await deletePoi(kv, poi.id, images, videos);
  assert(!(await images.get(photoId, "full")), "image removed after delete");
  eq((await getStats(kv)).total, 25, "stats after delete");
});

function mp4Bytes(size = 1024): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
  return bytes;
}

Deno.test("animal POI accepts a short video and delete removes it", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const form = uploadForm({
    cat: "animal",
    name: "测试动物",
    lat: 39.9928,
    lng: 116.3055,
  });
  const videoBytes = mp4Bytes(2048);
  form.set(
    "video",
    new File([videoBytes.slice().buffer as ArrayBuffer], "clip.mp4", { type: "video/mp4" }),
  );

  const { poi } = await createPoiFromUpload({ kv, images, videos, uid: "uid-v", form });
  assert(Boolean(poi.video_id), "video id");
  eq(poi.video_size, 2048, "video size");
  const stored = await videos.get(poi.video_id!);
  assert(Boolean(stored), "stored video");
  eq(stored!.mime, "video/mp4", "video mime");
  eq(stored!.bytes.byteLength, 2048, "stored video size");

  await deletePoi(kv, poi.id, images, videos);
  assert(!(await videos.get(poi.video_id!)), "video removed with POI");
});

Deno.test("video validation rejects wrong type and oversize", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();

  const wrong = uploadForm({
    cat: "animal",
    name: "测试动物",
    lat: 39.9928,
    lng: 116.3055,
  });
  wrong.set(
    "video",
    new File([new Uint8Array([1, 2, 3]).buffer], "clip.mp4", { type: "text/plain" }),
  );
  try {
    await createPoiFromUpload({ kv, images, videos, uid: "u", form: wrong });
    throw new Error("should reject wrong video type");
  } catch (err) {
    assert(err instanceof UploadError && err.status === 400, "wrong type status");
  }

  const big = uploadForm({
    cat: "animal",
    name: "测试动物",
    lat: 39.9928,
    lng: 116.3055,
  });
  const huge = mp4Bytes(5_000_001);
  big.set(
    "video",
    new File([huge.slice().buffer as ArrayBuffer], "clip.mp4", { type: "video/mp4" }),
  );
  try {
    await createPoiFromUpload({ kv, images, videos, uid: "u", form: big });
    throw new Error("should reject oversize video");
  } catch (err) {
    assert(err instanceof UploadError && err.status === 400, "oversize status");
  }
});

Deno.test("tree POI can include a plaque image and QR metadata", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const form = uploadForm({
    cat: "tree",
    name: "测试古树（铭牌）",
    lat: 39.9928,
    lng: 116.3055,
    meta: {
      species: "侧柏",
      qr_text: "https://tree.pku.edu.cn/t/1",
      qr_url: "https://tree.pku.edu.cn/t/1",
      qr_title: "古树 A01",
    },
  });
  const bytes = pngBytes().slice().buffer as ArrayBuffer;
  form.set("plaque", new File([bytes], "plaque.png", { type: "image/png" }));
  form.set("plaque_thumb", new File([bytes], "plaque-thumb.png", { type: "image/png" }));

  const { poi } = await createPoiFromUpload({ kv, images, videos, uid: "uid-p", form });
  eq(poi.photo_count, 2, "plaque counts as a second photo");
  eq(poi.photo_ids?.length, 2, "two photo ids");
  const plaqueId = String(poi.meta.plaque_photo_id ?? "");
  assert(Boolean(plaqueId), "plaque photo id in meta");
  eq(String(poi.meta.qr_text ?? ""), "https://tree.pku.edu.cn/t/1", "qr text");
  assert(Boolean(await images.get(plaqueId, "full")), "plaque full stored");
  assert(Boolean(await images.get(plaqueId, "thumb")), "plaque thumb stored");
});

Deno.test("existing tree can receive a plaque without a new main photo", async () => {
  const kv = new MemoryKvStore();
  await ensureSeed(kv, seed);
  const images = new MemoryImageStore();
  const videos = new MemoryVideoStore();
  const created = await createPoiFromUpload({
    kv,
    images,
    videos,
    uid: "uid-tree",
    form: uploadForm({
      cat: "tree",
      name: "测试补铭牌古树",
      lat: 39.9928,
      lng: 116.3055,
    }),
  });

  const form = new FormData();
  form.set(
    "meta",
    JSON.stringify({
      meta: {
        qr_text: "https://tree.pku.edu.cn/t/1",
        number: "110108A00001",
        species: "桧柏",
        age: "清朝（约310年）",
        type: "古树（一级）",
        level: "一级",
        ocr_text: "古树（一级） 编号：110108A00001 柏科：桧柏",
        ocr_issuer: "北京市园林绿化局2017年制",
      },
    }),
  );
  const bytes = pngBytes().slice().buffer as ArrayBuffer;
  form.set("plaque", new File([bytes], "plaque.png", { type: "image/png" }));
  form.set("plaque_thumb", new File([bytes], "plaque-thumb.png", { type: "image/png" }));

  const result = await addPhotoToPoi({
    kv,
    images,
    videos,
    uid: "uid-tree",
    poiId: created.poi.id,
    form,
  });
  eq(result.poi.photo_count, 2, "plaque-only keeps existing cover and adds one photo");
  assert(result.poi.photo_ids?.length === 2, "plaque id appended");
  eq(String(result.poi.meta.qr_text ?? ""), "https://tree.pku.edu.cn/t/1", "qr text merged");
  eq(String(result.poi.meta.number ?? ""), "110108A00001", "number merged");
  eq(String(result.poi.meta.species ?? ""), "桧柏", "species merged");
  eq(String(result.poi.meta.age ?? ""), "清朝（约310年）", "age merged");
  assert(Boolean(result.poi.meta.plaque_photo_id), "plaque photo id");
});
