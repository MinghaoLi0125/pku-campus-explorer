import type { KvStore } from "./kvstore.ts";

export interface RateDecision {
  ok: boolean;
  reason?: string;
}

export const UPLOADS_PER_DAY = 30;
export const UPLOADS_PER_MINUTE = 20;

/**
 * Coarse anti-abuse limits. Without real accounts this is deliberately simple:
 * a per-uid daily cap plus a per-IP-minute cap. Old keys are harmless and can
 * be cleaned up occasionally.
 */
export async function checkUploadRate(
  kv: KvStore,
  uid: string,
  ipHash: string,
  now = new Date(),
): Promise<RateDecision> {
  const day = now.toISOString().slice(0, 10);
  const minute = now.toISOString().slice(0, 16);
  const dayKey = ["rate", uid, "day", day];
  const minuteKey = ["rate", ipHash, "min", minute];

  const dayCount = (await kv.get<number>(dayKey)).value ?? 0;
  if (dayCount >= UPLOADS_PER_DAY) {
    return { ok: false, reason: `今天上传次数已达上限（${UPLOADS_PER_DAY} 次）` };
  }

  const minuteCount = (await kv.get<number>(minuteKey)).value ?? 0;
  if (minuteCount >= UPLOADS_PER_MINUTE) {
    return { ok: false, reason: "请求过于频繁，请稍后再试" };
  }

  await kv.set(dayKey, dayCount + 1);
  await kv.set(minuteKey, minuteCount + 1);
  return { ok: true };
}
