import { getOrCreateUid, hmacHex, parseCookies, UID_COOKIE } from "../lib/auth.ts";

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

Deno.test("hmac is deterministic and secret-dependent", async () => {
  const a = await hmacHex("secret-a", "hello");
  const b = await hmacHex("secret-a", "hello");
  const c = await hmacHex("secret-b", "hello");
  assert(a === b, "same secret/message should match");
  assert(a !== c, "different secret should differ");
  assert(a.length === 64, "sha256 hex length");
});

Deno.test("parseCookies handles multiple pairs", () => {
  const c = parseCookies("a=1; b=hello%20world; c=x=y");
  assert(c.a === "1", "a");
  assert(c.b === "hello world", "b decoded");
  assert(c.c === "x=y", "c keeps equals");
});

Deno.test("uid cookie round-trips and rejects tampering", async () => {
  const secret = "test-secret";
  const first = await getOrCreateUid(new Request("http://localhost/"), secret);
  assert(Boolean(first.setCookie), "first request should set a cookie");
  assert(first.uid.length > 10, "uid should be a uuid");

  const value = first.setCookie!.split(";")[0];
  assert(value.startsWith(`${UID_COOKIE}=`), "cookie name");

  const cookieHeader = value;
  const second = await getOrCreateUid(
    new Request("http://localhost/", { headers: { cookie: cookieHeader } }),
    secret,
  );
  assert(second.uid === first.uid, "valid cookie should keep uid");
  assert(second.setCookie === undefined, "valid cookie should not be reissued");

  const tampered = value.replace(/.$/, (ch) => (ch === "0" ? "1" : "0"));
  const third = await getOrCreateUid(
    new Request("http://localhost/", { headers: { cookie: tampered } }),
    secret,
  );
  assert(third.uid !== first.uid, "tampered cookie should get a new uid");
  assert(Boolean(third.setCookie), "tampered cookie should be replaced");
});
