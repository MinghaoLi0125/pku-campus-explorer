const encoder = new TextEncoder();

export const UID_COOKIE = "pku_explore";

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function serializeCookie(
  name: string,
  value: string,
  maxAgeSeconds = 60 * 60 * 24 * 365,
): string {
  return `${name}=${
    encodeURIComponent(value)
  }; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toHex(new Uint8Array(sig));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function getOrCreateUid(
  req: Request,
  secret: string,
): Promise<{ uid: string; setCookie?: string }> {
  const raw = parseCookies(req.headers.get("cookie"))[UID_COOKIE];
  if (raw) {
    const dot = raw.lastIndexOf(".");
    if (dot > 0) {
      const uid = raw.slice(0, dot);
      const sig = raw.slice(dot + 1);
      const expected = await hmacHex(secret, uid);
      if (safeEqual(sig, expected)) return { uid };
    }
  }
  const uid = crypto.randomUUID();
  const sig = await hmacHex(secret, uid);
  return { uid, setCookie: serializeCookie(UID_COOKIE, `${uid}.${sig}`) };
}

export async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(ip));
  return toHex(new Uint8Array(digest)).slice(0, 16);
}

export interface RequestInfo {
  remoteAddr?: unknown;
}

export function clientIp(req: Request, info?: RequestInfo): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const hostname = (info?.remoteAddr as { hostname?: string } | undefined)?.hostname;
  if (hostname) return hostname;
  return "unknown";
}
