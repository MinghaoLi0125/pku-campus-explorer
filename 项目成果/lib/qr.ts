export class QrError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export interface QrInfo {
  url: string;
  title?: string;
  description?: string;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .trim();
}

function firstMatch(text: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return decodeEntities(match[1]);
  }
  return undefined;
}

/**
 * Fetch a QR-code URL and extract a lightweight title/description.
 * Only hosts in the allowlist are fetched, to avoid becoming an open proxy.
 */
export async function resolveQrUrl(
  rawUrl: string,
  allowedHosts: string[],
): Promise<QrInfo> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new QrError(400, "二维码链接格式错误");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new QrError(400, "二维码链接必须是 http/https");
  }
  const host = url.hostname.toLowerCase();
  const allowed = allowedHosts.some((item) =>
    host === item.toLowerCase() || host.endsWith(`.${item.toLowerCase()}`)
  );
  if (!allowed) {
    throw new QrError(403, "仅支持校园域名链接的自动读取，可手动打开二维码链接");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url.toString(), {
      redirect: "follow",
      headers: { "user-agent": "campus-explorer-course/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) throw new QrError(502, `二维码链接返回 ${res.status}`);
    const text = (await res.text()).slice(0, 300_000);
    const title = firstMatch(text, [
      /<title[^>]*>([\s\S]*?)<\/title>/i,
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i,
    ]);
    const description = firstMatch(text, [
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
      /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i,
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i,
    ]);
    return { url: url.toString(), title, description };
  } catch (err) {
    if (err instanceof QrError) throw err;
    throw new QrError(502, "读取二维码链接失败（可能被网络限制）");
  } finally {
    clearTimeout(timer);
  }
}
