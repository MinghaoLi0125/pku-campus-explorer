import { clientIp, getOrCreateUid, hashIp } from "./lib/auth.ts";
import { D1ImageStore } from "./lib/image-store-d1.ts";
import { D1VideoStore } from "./lib/video-store-d1.ts";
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
import { type D1DatabaseLike, D1KvStore } from "./lib/kv-d1.ts";
import { QrError, resolveQrUrl } from "./lib/qr.ts";
import { checkUploadRate } from "./lib/rate.ts";
import { isCat, type Poi, type PoiSummary, type SeedFile } from "./lib/types.ts";
import { addPhotoToPoi, createPoiFromUpload, UploadError } from "./lib/upload.ts";

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  DB: D1DatabaseLike;
  ASSETS: AssetsBinding;
  BUCKET?: unknown;
  APP_SECRET?: string;
  ADMIN_TOKEN?: string;
  QR_ALLOWED_HOSTS?: string;
}

interface StoreBundle {
  kv: D1KvStore;
  images: D1ImageStore;
  videos: D1VideoStore;
}

let storesPromise: Promise<StoreBundle> | null = null;

async function getStores(env: Env, req: Request): Promise<StoreBundle> {
  if (!storesPromise) {
    storesPromise = (async () => {
      const kv = new D1KvStore(env.DB);
      const images = new D1ImageStore(env.DB);
      const videos = new D1VideoStore(env.DB);
      const seedRes = await env.ASSETS.fetch(
        new Request(new URL("/seed/pois.json", req.url), { method: "GET" }),
      );
      if (!seedRes.ok) throw new Error(`seed asset unavailable: ${seedRes.status}`);
      const seed = await seedRes.json() as SeedFile;
      await ensureSeed(kv, seed);
      return { kv, images, videos };
    })();
    storesPromise.catch(() => {
      storesPromise = null;
    });
  }
  return await storesPromise;
}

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

async function serveHtml(env: Env, req: Request, assetPath: string): Promise<Response> {
  const res = await env.ASSETS.fetch(
    new Request(new URL(assetPath, req.url), { method: "GET", headers: req.headers }),
  );
  if (!res.ok) return res;
  const html = (await res.text()).replace("<head>", '<head>\n  <base href="/">');
  const headers = new Headers(res.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-cache");
  return new Response(html, { status: res.status, headers });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const secret = env.APP_SECRET ?? "dev-only-secret-change-me";
    const adminToken = env.ADMIN_TOKEN ?? "";
    const qrAllowedHosts = (env.QR_ALLOWED_HOSTS ?? "pku.edu.cn,bjyl.gov.cn")
      .split(",").map((v) => v.trim()).filter(Boolean);
    const { uid, setCookie } = await getOrCreateUid(req, secret);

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

      if (
        !path.startsWith("/api/") && !path.startsWith("/img/") &&
        !path.startsWith("/thumb/") && !path.startsWith("/video/")
      ) {
        if (path === "/" || path === "/index.html") {
          return withCookie(await serveHtml(env, req, "/index.html"));
        }
        if (path.startsWith("/poi/")) {
          return withCookie(await serveHtml(env, req, "/poi.html"));
        }
        if (["/upload", "/leaderboard", "/stats", "/about", "/me", "/admin"].includes(path)) {
          return withCookie(await serveHtml(env, req, `${path}.html`));
        }
        return withCookie(await env.ASSETS.fetch(req));
      }

      const { kv, images, videos } = await getStores(env, req);

      if (path === "/api/pois" && req.method === "GET") {
        const catParam = url.searchParams.get("cat");
        const cat = catParam && isCat(catParam) ? catParam : undefined;
        const pois = await listPois(kv, { cat });
        return withCookie(json({ pois: pois.map(toSummary) }));
      }

      if (path === "/api/pois" && req.method === "POST") {
        const rate = await checkUploadRate(kv, uid, await hashIp(clientIp(req)));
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
        const rate = await checkUploadRate(kv, uid, await hashIp(clientIp(req)));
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
        return withCookie(json(await getStats(kv)));
      }

      if (path === "/api/leaderboard" && req.method === "GET") {
        return withCookie(json({ rows: await getLeaderboard(kv) }));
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
        const allowed = adminToken
          ? (req.headers.get("x-admin-token") === adminToken ||
            url.searchParams.get("token") === adminToken)
          : false;
        if (!allowed) return withCookie(json({ error: "无权限" }, 403));
        const [, , , action, ...rest] = path.split("/");
        const id = decodeURIComponent(rest.join("/"));
        if (action === "hide") {
          const poi = await hidePoi(kv, id);
          return withCookie(json({ ok: Boolean(poi), poi }));
        }
        if (action === "delete") {
          return withCookie(json({ ok: await deletePoi(kv, id, images, videos) }));
        }
        return withCookie(json({ error: "未知操作" }, 404));
      }

      if (path === "/api/qr/resolve" && req.method === "POST") {
        const body = await req.json().catch(() => null) as { url?: unknown } | null;
        if (typeof body?.url !== "string") {
          return withCookie(json({ error: "缺少 url" }, 400));
        }
        try {
          const info = await resolveQrUrl(body.url, qrAllowedHosts);
          return withCookie(json({ ok: true, ...info }));
        } catch (err) {
          if (err instanceof QrError) {
            return withCookie(json({ error: err.message }, err.status));
          }
          throw err;
        }
      }

      if (path === "/api/ip") {
        return withCookie(json({ ip: clientIp(req) }));
      }

      return withCookie(json({ error: "Not found" }, 404));
    } catch (err) {
      if (err instanceof UploadError) {
        return withCookie(json({ error: err.message }, err.status));
      }
      console.error("request failed", req.method, path, err);
      return withCookie(json({ error: "服务器内部错误" }, 500));
    }
  },
};
