/**
 * Request authentication and safe Firestore path construction.
 *
 * Every function used to be `onRequest({ cors: true })` and read `uid` straight
 * out of the request body. Two consequences:
 *
 *  - IDOR. Anyone could read, modify or append to any account's knowledge and
 *    progress just by sending a different uid. `cors: true` allows any origin,
 *    so a page in any browser could do it.
 *  - Unlimited spend. rateLimiter keys its quota on the same body-supplied uid
 *    (`quota/${uid}`), so rotating the value bypassed the daily and per-minute
 *    caps entirely and ran up Gemini charges on this project.
 *
 * The uid now comes only from a verified Firebase ID token; the body value is
 * ignored.
 */
// onRequest hands the handler a firebase-functions Request and a plain
// express Response; Response is not re-exported from the https module.
import type { Request } from "firebase-functions/v2/https";
import type { Response } from "express";
import * as logger from "firebase-functions/logger";
import { getAuth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";

/**
 * Origins allowed to call these functions.
 *
 * Set ALLOWED_ORIGINS (comma-separated) in the function config. `cors: true`
 * previously accepted every origin, which is what made the IDOR reachable from
 * any website the user happened to visit.
 */
export function allowedOrigins(): string[] | boolean {
  const configured = (process.env.ALLOWED_ORIGINS || "").trim();
  if (!configured) {
    // No allowlist configured: refuse cross-origin browser calls rather than
    // silently falling back to "any origin".
    return false;
  }
  return configured.split(",").map((o) => o.trim()).filter(Boolean);
}

export interface AuthResult {
  uid: string | null;
  /** Set when uid is null; already written to the response. */
  failed: boolean;
}

/**
 * Resolve the caller's uid from the Authorization header.
 *
 * Writes a 401 and returns `{ uid: null, failed: true }` when the token is
 * missing or invalid, so callers can `if (auth.failed) return;`.
 */
export async function authenticate(req: Request, res: Response): Promise<AuthResult> {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    res.status(401).json({ error: "Missing Authorization: Bearer <Firebase ID token>" });
    return { uid: null, failed: true };
  }

  try {
    const decoded = await getAuth().verifyIdToken(match[1]);
    return { uid: decoded.uid, failed: false };
  } catch (err) {
    // Do not echo the verification error: it distinguishes "expired" from
    // "forged" and helps an attacker tune their attempts.
    logger.warn("ID token verification failed", err);
    res.status(401).json({ error: "Invalid or expired ID token" });
    return { uid: null, failed: true };
  }
}

/**
 * Firestore document ids may not contain "/" -- a uid like
 * `a/knowledge/x/evil` in a template literal such as
 * `db.doc(\`users/${uid}/knowledge/${id}\`)` silently addresses a completely
 * different path. Verified uids never contain "/", but ids that arrive in the
 * body still do, so build every path from validated segments.
 */
export function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) {
    throw new Error(`${label} is required`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error(`${label} contains characters that are not allowed`);
  }
  return value;
}

/** users/{uid} */
export function userDoc(db: Firestore, uid: string) {
  return db.collection("users").doc(assertSafeId(uid, "uid"));
}

/** users/{uid}/knowledge */
export function knowledgeCollection(db: Firestore, uid: string) {
  return userDoc(db, uid).collection("knowledge");
}

/** users/{uid}/knowledge/{knowledgeId} */
export function knowledgeDoc(db: Firestore, uid: string, knowledgeId: string) {
  return knowledgeCollection(db, uid).doc(assertSafeId(knowledgeId, "knowledgeId"));
}

/** users/{uid}/questions/{questionId} */
export function questionDoc(db: Firestore, uid: string, questionId: string) {
  return userDoc(db, uid).collection("questions").doc(assertSafeId(questionId, "questionId"));
}

/** users/{uid}/progress */
export function progressCollection(db: Firestore, uid: string) {
  return userDoc(db, uid).collection("progress");
}

/** users/{uid}/progress/{sessionId} */
export function progressDoc(db: Firestore, uid: string, sessionId: string) {
  return progressCollection(db, uid).doc(assertSafeId(sessionId, "sessionId"));
}

/** users/{uid}/study_logs */
export function studyLogsCollection(db: Firestore, uid: string) {
  return userDoc(db, uid).collection("study_logs");
}

/** quota/{uid} */
export function quotaDoc(db: Firestore, uid: string) {
  return db.collection("quota").doc(assertSafeId(uid, "uid"));
}
