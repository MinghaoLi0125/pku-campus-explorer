import { cosineSimilarity, geohash6, haversineMeters, isPkuArea, normalize } from "../lib/geo.ts";

function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

function close(a: number, b: number, eps: number, message: string): void {
  if (Math.abs(a - b) > eps) throw new Error(`${message}: ${a} != ${b}`);
}

Deno.test("haversine: same point is zero", () => {
  close(haversineMeters(39.9928, 116.3055, 39.9928, 116.3055), 0, 1e-9, "same point");
});

Deno.test("haversine: one degree latitude is about 111 km", () => {
  const d = haversineMeters(39, 116, 40, 116);
  close(d, 111195, 500, "one degree latitude");
});

Deno.test("haversine: PKU landmarks are hundreds of meters apart", () => {
  const d = haversineMeters(39.99264, 116.30579, 39.99319, 116.30453);
  assert(d > 100 && d < 300, `unexpected distance ${d}`);
});

Deno.test("isPkuArea accepts campus and rejects distant points", () => {
  assert(isPkuArea(39.9928, 116.3055), "campus center should be inside");
  assert(!isPkuArea(39.9042, 116.4074), "Tiananmen should be outside");
});

Deno.test("geohash6 is stable and six chars", () => {
  const h = geohash6(39.9928, 116.3055);
  assert(h.length === 6, "geohash length");
  assert(h === geohash6(39.9928, 116.3055), "geohash should be deterministic");
  assert(h !== geohash6(39.9, 116.4), "different points should differ");
});

Deno.test("cosine similarity handles identical and orthogonal vectors", () => {
  close(cosineSimilarity([1, 2, 3], [1, 2, 3]), 1, 1e-9, "identical");
  close(cosineSimilarity([1, 0], [0, 1]), 0, 1e-9, "orthogonal");
  close(cosineSimilarity([0, 0], [1, 1]), 0, 1e-9, "zero vector");
});

Deno.test("normalize returns unit length", () => {
  const v = normalize([3, 4]);
  close(Math.sqrt(v[0] ** 2 + v[1] ** 2), 1, 1e-9, "norm");
});
