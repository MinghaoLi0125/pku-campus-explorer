import { isPkuArea } from "./geo.ts";
import type { ImageStore } from "./image-store.ts";
import type { VideoStore } from "./video-store.ts";
import { getPoi, putPoi, recomputeStats } from "./kv.ts";
import type { KvStore } from "./kvstore.ts";
import { type Cat, isCat, type Poi } from "./types.ts";

export const MAX_IMAGE_BYTES = 1_200_000;
export const MAX_THUMB_BYTES = 250_000;
export const MAX_VIDEO_BYTES = 5_000_000;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export class UploadError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

interface BaseInput {
  kv: KvStore;
  images: ImageStore;
  videos: VideoStore;
  uid: string;
  now?: string;
}

export interface CreatePoiInput extends BaseInput {
  form: FormData;
}

export interface AddPhotoInput extends BaseInput {
  poiId: string;
  form: FormData;
}

export interface UploadResult {
  poi: Poi;
  photoId: string;
}

function bad(message: string): never {
  throw new UploadError(400, message);
}

function parseJsonObject(form: FormData): Record<string, unknown> {
  const raw = form.get("meta");
  if (typeof raw !== "string") bad("缺少点位信息");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    bad("点位信息格式错误");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    bad("点位信息格式错误");
  }
  return parsed as Record<string, unknown>;
}

function text(value: unknown, max: number, label: string, required = false): string {
  if (typeof value !== "string") {
    if (required) bad(`请填写${label}`);
    return "";
  }
  const s = value.trim();
  if (required && !s) bad(`请填写${label}`);
  if (s.length > max) bad(`${label}不能超过 ${max} 个字符`);
  return s;
}

function tagsOf(value: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(value)) {
    list = value.map((v) => String(v).trim());
  } else if (typeof value === "string") {
    list = value.split(/[,，]/).map((v) => v.trim());
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of list) {
    if (!tag || seen.has(tag)) continue;
    if (tag.length > 20) bad("单个标签不能超过 20 个字符");
    seen.add(tag);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

function extraMeta(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const textValue = JSON.stringify(value);
  if (textValue.length > 4000) bad("补充信息过长");
  return value as Record<string, unknown>;
}

function number(value: unknown, label: string): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) bad(`${label}格式错误`);
  return n;
}

function detectMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

async function readImage(
  form: FormData,
  name: string,
  maxBytes: number,
  label: string,
): Promise<{ mime: string; bytes: Uint8Array }> {
  const value = form.get(name);
  if (value === null || typeof value === "string") bad(`请上传${label}`);
  const file = value as File;
  const declared = file.type || "application/octet-stream";
  if (!ALLOWED_MIME.has(declared)) bad(`${label}只支持 JPEG / PNG / WebP`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) bad(`${label}是空文件`);
  if (bytes.byteLength > maxBytes) {
    bad(`${label}太大了，请压缩后重试（上限 ${Math.round(maxBytes / 1000)}KB）`);
  }
  const detected = detectMime(bytes);
  if (!detected) bad(`${label}不是有效的图片文件`);
  return { mime: detected, bytes };
}

function detectVideoMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return "ftyp";
  }
  if (
    bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return "webm";
  }
  return null;
}

async function readVideo(
  form: FormData,
): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const value = form.get("video");
  if (value === null) return null;
  if (typeof value === "string") bad("视频格式错误");
  const file = value as File;
  const declared = file.type || "";
  if (!ALLOWED_VIDEO_MIME.has(declared)) bad("视频只支持 MP4 / WebM / MOV");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) bad("视频是空文件");
  if (bytes.byteLength > MAX_VIDEO_BYTES) {
    bad(`视频太大了，请换短一点的片段（上限 ${Math.round(MAX_VIDEO_BYTES / 1_000_000)}MB）`);
  }
  if (!detectVideoMime(bytes)) bad("不是有效的视频文件");
  return { mime: declared, bytes };
}

async function readOptionalImage(
  form: FormData,
  name: string,
  maxBytes: number,
  label: string,
): Promise<{ mime: string; bytes: Uint8Array } | null> {
  if (form.get(name) === null) return null;
  return await readImage(form, name, maxBytes, label);
}

async function storePhoto(
  images: ImageStore,
  photoId: string,
  full: { mime: string; bytes: Uint8Array },
  thumb: { mime: string; bytes: Uint8Array },
  uid: string,
  now: string,
  width?: number,
  height?: number,
): Promise<void> {
  await images.put(photoId, "full", full.mime, full.bytes, {
    width,
    height,
    created_by: uid,
    created_at: now,
  });
  await images.put(photoId, "thumb", thumb.mime, thumb.bytes, {
    width,
    height,
    created_by: uid,
    created_at: now,
  });
}

export async function createPoiFromUpload(input: CreatePoiInput): Promise<UploadResult> {
  const meta = parseJsonObject(input.form);
  const catRaw = String(meta.cat ?? "");
  if (!isCat(catRaw)) bad("请选择正确的类别");
  const cat: Cat = catRaw;

  const name = text(meta.name, 40, "名称", true);
  const desc = text(meta.desc, 1000, "简介");
  const tags = tagsOf(meta.tags);
  const extra = extraMeta(meta.meta);
  const lat = number(meta.lat, "纬度");
  const lng = number(meta.lng, "经度");
  if (!isPkuArea(lat, lng)) bad("点位需在北大校园范围内");

  const full = await readImage(input.form, "image", MAX_IMAGE_BYTES, "照片");
  const thumb = await readImage(input.form, "thumb", MAX_THUMB_BYTES, "缩略图");
  const video = cat === "animal" ? await readVideo(input.form) : null;
  const plaque = cat === "tree"
    ? await readOptionalImage(input.form, "plaque", MAX_IMAGE_BYTES, "铭牌照片")
    : null;
  const plaqueThumb = plaque
    ? await readOptionalImage(input.form, "plaque_thumb", MAX_THUMB_BYTES, "铭牌缩略图")
    : null;
  if (plaque && !plaqueThumb) bad("请同时上传铭牌缩略图");

  const now = input.now ?? new Date().toISOString();
  const photoId = crypto.randomUUID();
  const width = Number.isFinite(Number(meta.width)) ? Number(meta.width) : undefined;
  const height = Number.isFinite(Number(meta.height)) ? Number(meta.height) : undefined;
  await storePhoto(input.images, photoId, full, thumb, input.uid, now, width, height);

  let plaqueId: string | undefined;
  if (plaque && plaqueThumb) {
    plaqueId = crypto.randomUUID();
    await storePhoto(input.images, plaqueId, plaque, plaqueThumb, input.uid, now);
  }

  const photoIds: string[] = [photoId];
  if (plaqueId) photoIds.push(plaqueId);
  const metaObj: Record<string, unknown> = { ...extra };
  if (plaqueId) metaObj.plaque_photo_id = plaqueId;
  for (const key of ["qr_text", "qr_url", "qr_title", "qr_description"]) {
    if (typeof metaObj[key] === "string") metaObj[key] = (metaObj[key] as string).slice(0, 1000);
  }

  const poi: Poi = {
    id: `p-${crypto.randomUUID().slice(0, 8)}`,
    cat,
    name,
    lat,
    lng,
    desc,
    tags,
    meta: metaObj,
    created_by: input.uid,
    created_at: now,
    updated_at: now,
    cover_photo: photoId,
    photo_count: photoIds.length,
    photo_ids: photoIds,
    status: "active",
    source: "用户上传",
    verified: false,
  };
  if (video) {
    const videoId = crypto.randomUUID();
    await input.videos.put(videoId, video.mime, video.bytes, {
      created_by: input.uid,
      created_at: now,
    });
    poi.video_id = videoId;
    poi.video_mime = video.mime;
    poi.video_size = video.bytes.byteLength;
  }
  await putPoi(input.kv, poi);
  await recomputeStats(input.kv);
  return { poi, photoId };
}

export async function addPhotoToPoi(input: AddPhotoInput): Promise<UploadResult> {
  const poi = await getPoi(input.kv, input.poiId);
  if (!poi || poi.status !== "active") throw new UploadError(404, "点位不存在");

  // Metadata is optional for "add a photo"; extra metadata is merged below.
  const metaObj = parseJsonObject(input.form);
  const extra = extraMeta(metaObj.meta);
  const hasImage = input.form.get("image") !== null;
  const hasThumb = input.form.get("thumb") !== null;
  if (hasImage !== hasThumb) bad("请同时上传照片和缩略图");
  const full = hasImage ? await readImage(input.form, "image", MAX_IMAGE_BYTES, "照片") : null;
  const thumb = hasThumb ? await readImage(input.form, "thumb", MAX_THUMB_BYTES, "缩略图") : null;
  const video = poi.cat === "animal" ? await readVideo(input.form) : null;
  const plaque = poi.cat === "tree"
    ? await readOptionalImage(input.form, "plaque", MAX_IMAGE_BYTES, "铭牌照片")
    : null;
  const plaqueThumb = plaque
    ? await readOptionalImage(input.form, "plaque_thumb", MAX_THUMB_BYTES, "铭牌缩略图")
    : null;
  if (plaque && !plaqueThumb) bad("请同时上传铭牌缩略图");
  if (!full && !plaque) bad("请上传照片或铭牌");
  const now = input.now ?? new Date().toISOString();

  let photoId: string | undefined;
  if (full && thumb) {
    photoId = crypto.randomUUID();
    await storePhoto(input.images, photoId, full, thumb, input.uid, now);
  }

  let plaqueId: string | undefined;
  if (plaque && plaqueThumb) {
    plaqueId = crypto.randomUUID();
    await storePhoto(input.images, plaqueId, plaque, plaqueThumb, input.uid, now);
  }

  if (video) {
    if (poi.video_id) await input.videos.delete(poi.video_id);
    const videoId = crypto.randomUUID();
    await input.videos.put(videoId, video.mime, video.bytes, {
      created_by: input.uid,
      created_at: now,
    });
    poi.video_id = videoId;
    poi.video_mime = video.mime;
    poi.video_size = video.bytes.byteLength;
  }

  poi.photo_ids = [...(poi.photo_ids ?? [])];
  if (photoId) poi.photo_ids.push(photoId);
  if (plaqueId) poi.photo_ids.push(plaqueId);
  poi.photo_count = poi.photo_ids.length;
  poi.cover_photo = poi.cover_photo ?? photoId ?? plaqueId ?? null;
  const mergedMeta: Record<string, unknown> = { ...poi.meta };
  for (
    const key of [
      "qr_text",
      "qr_url",
      "qr_title",
      "qr_description",
      "number",
      "species",
      "age",
      "type",
      "level",
      "ocr_text",
      "ocr_issuer",
    ]
  ) {
    if (typeof extra[key] === "string") {
      mergedMeta[key] = (extra[key] as string).slice(0, 2000);
    }
  }
  if (plaqueId) mergedMeta.plaque_photo_id = plaqueId;
  poi.meta = mergedMeta;
  poi.updated_at = now;
  await putPoi(input.kv, poi);
  await recomputeStats(input.kv);
  return { poi, photoId: photoId ?? plaqueId ?? "" };
}
