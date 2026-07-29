import { THRESHOLDS } from "../../src/shared/thresholds";
import { quotaDoc } from "./auth";

export async function checkQuotaAndRateLimit(db: any, uid: string): Promise<{ allowed: boolean; message?: string }> {
  if (!uid) return { allowed: true };

  // The quota is keyed on the caller's uid, which now comes from a verified
  // token -- while it was read from the request body, rotating it bypassed
  // both the daily and per-minute caps.
  const quotaRef = quotaDoc(db, uid);
  const now = new Date();
  const todayStr = now.toISOString().split("T")[0]; // YYYY-MM-DD
  const nowMs = now.getTime();

  try {
    const doc = await quotaRef.get();
    let data = doc.exists ? doc.data() : null;

    let dayCount = data?.dayCount || 0;
    let lastDayReset = data?.lastDayReset || "";
    let minCount = data?.minCount || 0;
    let lastMinReset = data?.lastMinReset || 0;

    // Reset daily count if date changed
    if (lastDayReset !== todayStr) {
      dayCount = 0;
      lastDayReset = todayStr;
    }

    // Reset minute count if 60 seconds passed
    if (nowMs - lastMinReset > 60000) {
      minCount = 0;
      lastMinReset = nowMs;
    }

    if (dayCount >= THRESHOLDS.DAILY_QUOTA_LIMIT) {
      return {
        allowed: false,
        message: `1日の生成制限 (${THRESHOLDS.DAILY_QUOTA_LIMIT}回/日) に達しました。明日再度お試しください。`,
      };
    }

    if (minCount >= THRESHOLDS.MINUTE_QUOTA_LIMIT) {
      return {
        allowed: false,
        message: `短時間での連打防止制限 (${THRESHOLDS.MINUTE_QUOTA_LIMIT}回/分) に達しました。1分ほど置いてお試しください。`,
      };
    }

    // Increment and save
    await quotaRef.set(
      {
        uid,
        dayCount: dayCount + 1,
        lastDayReset,
        minCount: minCount + 1,
        lastMinReset,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    return { allowed: true };
  } catch (err: any) {
    console.error("Error in checkQuotaAndRateLimit:", err);
    return { allowed: true }; // Fallback to allow if quota check fails
  }
}
