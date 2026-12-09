import { QrError, resolveQrUrl } from "../lib/qr.ts";

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

Deno.test("QR resolver extracts title/description from allowed host", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (() =>
    Promise.resolve(
      new Response(
        '<html><head><title>古树 A01 · 侧柏</title><meta name="description" content="树龄约 120 年"></head></html>',
        { status: 200, headers: { "content-type": "text/html" } },
      ),
    )) as typeof fetch;
  try {
    const info = await resolveQrUrl("https://tree.pku.edu.cn/t/1", ["pku.edu.cn"]);
    assert(info.title === "古树 A01 · 侧柏", "title");
    assert(info.description === "树龄约 120 年", "description");
    assert(info.url === "https://tree.pku.edu.cn/t/1", "url");
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("QR resolver blocks non-allowlisted hosts", async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (() => {
    called = true;
    return Promise.resolve(new Response("should not fetch", { status: 200 }));
  }) as typeof fetch;
  try {
    try {
      await resolveQrUrl("https://example.com/t/1", ["pku.edu.cn"]);
      throw new Error("should have rejected host");
    } catch (err) {
      assert(err instanceof QrError && err.status === 403, "403 for disallowed host");
      assert(!called, "must not fetch disallowed host");
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("QR resolver rejects malformed URLs", async () => {
  try {
    await resolveQrUrl("not a url", ["pku.edu.cn"]);
    throw new Error("should have rejected");
  } catch (err) {
    assert(err instanceof QrError && err.status === 400, "400 for malformed URL");
  }
});
