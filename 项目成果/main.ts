import { clientIp, getOrCreateUid, hashIp } from "./lib/auth.ts";
import { FileImageStore } from "./lib/image-store-file.ts";
import { FileVideoStore } from "./lib/video-store-file.ts";
import {
  deletePoi,
  ensureSeed,
  getLeaderboard,
  getPoi,
  getStats,
  getUser,
  hidePoi,
  listPois,
  setNickname,
} from "./lib/kv.ts";
import { openDenoKv } from "./lib/kv-deno.ts";
import { QrError, resolveQrUrl } from "./lib/qr.ts";
import { checkUploadRate } from "./lib/rate.ts";
import { isCat, type Poi, type PoiSummary, type SeedFile } from "./lib/types.ts";
import { addPhotoToPoi, createPoiFromUpload, UploadError } from "./lib/upload.ts";

const kv = await openDenoKv();
const images = new FileImageStore("./.data/images");
const videos = new FileVideoStore("./.data/videos");
const seed = JSON.parse(
  await Deno.readTextFile(new URL("./seed/pois.json", import.meta.url)),
) as SeedFile;
await ensureSeed(kv, seed);

const APP_SECRET = Deno.env.get("APP_SECRET") ?? "dev-only-secret-change-me";
const ADMIN_TOKEN = Deno.env.get("ADMIN_TOKEN") ?? "";
const PORT = Number(Deno.env.get("PORT") ?? "8000");
const BASE_PATH = (Deno.env.get("BASE_PATH") ?? "").replace(/\/+$/, "");
const QR_ALLOWED_HOSTS = (Deno.env.get("QR_ALLOWED_HOSTS") ?? "pku.edu.cn,bjyl.gov.cn")
  .split(",").map((v) => v.trim()).filter(Boolean);
const IS_DEPLOY = Boolean(
  Deno.env.get("DENO_DEPLOYMENT_ID") || Deno.env.get("DENO_REGION"),
);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const BLOCKED_PATHS = ["/ocr-test", "/test-plaque.jpg", "/vendor/jsqr"];

function json(data: unknown, status = 200, extra: HeadersInit = {}): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers });
}

function toSummary(poi: Poi): PoiSummary {
  return {
    id: poi.id,
    cat: poi.cat,
    name: poi.name,
    lat: poi.lat,
    lng: poi.lng,
    desc: poi.desc,
    tags: poi.tags,
    cover: poi.cover_photo ? `thumb/${poi.cover_photo}` : null,
    photo_count: poi.photo_count,
    verified: poi.verified ?? false,
  };
}

function cleanNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/\s+/g, " ");
  if (s.length < 1 || s.length > 20) return null;
  if (!/^[\p{L}\p{N}_\-. ]+$/u.test(s)) return null;
  return s;
}

async function serveStatic(pathname: string): Promise<Response> {
  let clean = pathname.replace(/^\/+/, "");
  if (clean === "") clean = "index.html";
  if (clean.includes("..") || clean.includes("\0")) {
    return new Response("Not found", { status: 404 });
  }

  const candidates = [clean];
  if (!clean.includes(".")) candidates.push(`${clean}.html`);

  for (const candidate of candidates) {
    try {
      const url = new URL(`./static/${candidate}`, import.meta.url);
      const data = await Deno.readFile(url);
      const ext = candidate.slice(candidate.lastIndexOf("."));
      const type = MIME[ext] ?? "application/octet-stream";
      const isVendor = candidate.startsWith("vendor/");
      const isHtml = ext === ".html";
      let body: BodyInit = data;
      if (isHtml) {
        const baseHref = `${BASE_PATH}/`.replace(/\/{2,}/g, "/");
        const html = new TextDecoder().decode(data).replace(
          "<head>",
          `<head>\n  <base href="${baseHref}">`,
        );
        body = html;
      }
      return new Response(body, {
        headers: {
          "content-type": type,
          "cache-control": isHtml
            ? "no-cache"
            : isVendor
            ? "public, max-age=31536000, immutable"
            : "public, max-age=3600",
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      // try next candidate
    }
  }
  return new Response("Not found", { status: 404 });
}

function isAdmin(req: Request, url: URL): boolean {
  if (!ADMIN_TOKEN) return false;
  const header = req.headers.get("x-admin-token");
  const query = url.searchParams.get("token");
  return header === ADMIN_TOKEN || query === ADMIN_TOKEN;
}

const handler = async (req: Request, info: Deno.ServeHandlerInfo): Promise<Response> => {
  const url = new URL(req.url);
  let path = url.pathname;
  if (BASE_PATH && path.startsWith(BASE_PATH)) {
    path = path.slice(BASE_PATH.length) || "/";
  }
  const { uid, setCookie } = await getOrCreateUid(req, APP_SECRET);

  const withCookie = (res: Response): Response => {
    if (!setCookie) return res;
    const headers = new Headers(res.headers);
    headers.append("Set-Cookie", setCookie);
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  };

  try {
    if (BLOCKED_PATHS.some((item) => path === item || path.startsWith(`${item}/`))) {
      return withCookie(new Response("Not found", { status: 404 }));
    }

    if (path === "/api/health") {
      return withCookie(json({ ok: true, uid }));
    }

    if (path === "/api/pois" && req.method === "GET") {
      const catParam = url.searchParams.get("cat");
      const cat = catParam && isCat(catParam) ? catParam : undefined;
      const pois = await listPois(kv, { cat });
      return withCookie(json({ pois: pois.map(toSummary) }));
    }

    if (path === "/api/pois" && req.method === "POST") {
      const rate = await checkUploadRate(kv, uid, await hashIp(clientIp(req, info)));
      if (!rate.ok) return withCookie(json({ error: rate.reason }, 429));
      const form = await req.formData().catch(() => null);
      if (!form) return withCookie(json({ error: "上传格式错误" }, 400));
      const result = await createPoiFromUpload({ kv, images, videos, uid, form });
      return withCookie(json({ ok: true, poi: result.poi }, 201));
    }

    if (path.startsWith("/api/pois/") && path.endsWith("/photos") && req.method === "POST") {
      const poiId = decodeURIComponent(
        path.slice("/api/pois/".length, -"/photos".length),
      );
      const rate = await checkUploadRate(kv, uid, await hashIp(clientIp(req, info)));
      if (!rate.ok) return withCookie(json({ error: rate.reason }, 429));
      const form = await req.formData().catch(() => null);
      if (!form) return withCookie(json({ error: "上传格式错误" }, 400));
      const result = await addPhotoToPoi({ kv, images, videos, uid, poiId, form });
      return withCookie(json({ ok: true, poi: result.poi }, 201));
    }

    if (path.startsWith("/api/pois/") && req.method === "GET") {
      const id = decodeURIComponent(path.slice("/api/pois/".length));
      const poi = await getPoi(kv, id);
      if (!poi || poi.status !== "active") {
        return withCookie(json({ error: "点位不存在" }, 404));
      }
      return withCookie(json({ poi }));
    }

    if (path === "/api/me" && req.method === "GET") {
      const user = await getUser(kv, uid);
      return withCookie(json({ uid, user }));
    }

    if (path === "/api/me" && req.method === "POST") {
      const body = await req.json().catch(() => null) as { nickname?: unknown } | null;
      const nickname = cleanNickname(body?.nickname);
      if (!nickname) {
        return withCookie(
          json({ error: "昵称需为 1-20 个字符，可含中文、字母、数字、空格、_-. " }, 400),
        );
      }
      const existing = await kv.get<string>(["nickname", nickname.toLocaleLowerCase()]);
      if (existing.value && existing.value !== uid) {
        return withCookie(json({ error: "这个昵称已经被使用了，换一个吧" }, 409));
      }
      const user = await setNickname(kv, uid, nickname);
      return withCookie(json({ user }));
    }

    if (path === "/api/stats" && req.method === "GET") {
      const stats = await getStats(kv);
      return withCookie(json(stats));
    }

    if (path === "/api/leaderboard" && req.method === "GET") {
      const rows = await getLeaderboard(kv);
      return withCookie(json({ rows }));
    }

    if (
      (path.startsWith("/img/") || path.startsWith("/thumb/")) &&
      (req.method === "GET" || req.method === "HEAD")
    ) {
      const kind = path.startsWith("/img/") ? "full" : "thumb";
      const prefix = kind === "full" ? "/img/" : "/thumb/";
      const id = decodeURIComponent(path.slice(prefix.length));
      const image = await images.get(id, kind);
      if (!image) return withCookie(new Response("Not found", { status: 404 }));
      return withCookie(
        new Response(image.bytes.slice().buffer as ArrayBuffer, {
          headers: {
            "content-type": image.mime,
            "cache-control": "public, max-age=31536000, immutable",
            "x-content-type-options": "nosniff",
          },
        }),
      );
    }

    if (
      path.startsWith("/video/") &&
      (req.method === "GET" || req.method === "HEAD")
    ) {
      const id = decodeURIComponent(path.slice("/video/".length));
      const video = await videos.get(id);
      if (!video) return withCookie(new Response("Not found", { status: 404 }));
      return withCookie(
        new Response(video.bytes.slice().buffer as ArrayBuffer, {
          headers: {
            "content-type": video.mime,
            "content-length": String(video.bytes.byteLength),
            "cache-control": "public, max-age=31536000, immutable",
            "accept-ranges": "none",
            "x-content-type-options": "nosniff",
          },
        }),
      );
    }

    if (path.startsWith("/api/admin/") && req.method === "POST") {
      if (!isAdmin(req, url)) {
        return withCookie(json({ error: "无权限" }, 403));
      }
      const [, , , action, ...rest] = path.split("/");
      const id = decodeURIComponent(rest.join("/"));
      if (action === "hide") {
        const poi = await hidePoi(kv, id);
        return withCookie(json({ ok: Boolean(poi), poi }));
      }
      if (action === "delete") {
        const ok = await deletePoi(kv, id, images, videos);
        return withCookie(json({ ok }));
      }
      return withCookie(json({ error: "未知操作" }, 404));
    }

    if (path === "/api/qr/resolve" && req.method === "POST") {
      const body = await req.json().catch(() => null) as { url?: unknown } | null;
      if (typeof body?.url !== "string") {
        return withCookie(json({ error: "缺少 url" }, 400));
      }
      try {
        const info = await resolveQrUrl(body.url, QR_ALLOWED_HOSTS);
        return withCookie(json({ ok: true, ...info }));
      } catch (err) {
        if (err instanceof QrError) return withCookie(json({ error: err.message }, err.status));
        throw err;
      }
    }

    if (path === "/api/ip") {
      const ip = clientIp(req, info);
      return withCookie(json({ ip }));
    }

    if (req.method === "GET" || req.method === "HEAD") {
      if (path === "/" || path === "/index.html") {
        return withCookie(await serveStatic("index.html"));
      }
      if (path.startsWith("/poi/")) {
        return withCookie(await serveStatic("poi.html"));
      }
      if (["/upload", "/leaderboard", "/stats", "/about", "/me", "/admin"].includes(path)) {
        return withCookie(await serveStatic(`${path.slice(1)}.html`));
      }
      return withCookie(await serveStatic(path));
    }

    return withCookie(json({ error: "Method not allowed" }, 405));
  } catch (err) {
    if (err instanceof UploadError) {
      return withCookie(json({ error: err.message }, err.status));
    }
    console.error("request failed", req.method, path, err);
    return withCookie(json({ error: "服务器内部错误" }, 500));
  }
};

const server = IS_DEPLOY ? Deno.serve(handler) : Deno.serve({ port: PORT }, handler);

console.log(`燕园探索 listening on http://localhost:${server.addr.port}`);
