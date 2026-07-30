/**
 * The shape of the "prepare today's material" background job.
 *
 * Defined once and imported by BOTH server.ts (which runs the job) and the
 * React client (which polls and renders it). The two sides disagreeing about a
 * status string would show a job as stuck forever, which is precisely the class
 * of bug that duplicated definitions have caused here before.
 */

import type { ThrottleSnapshot } from "./rateLimit";

/** guide = セッション解説, quiz = 3問クイズ */
export type PrepTaskKind = "guide" | "quiz";

export type PrepTaskStatus = "pending" | "running" | "done" | "skipped" | "failed";

export interface PrepTask {
  sessionId: string;
  theme: string;
  kind: PrepTaskKind;
  status: PrepTaskStatus;
  /** Human-readable outcome, shown as-is in the UI. */
  detail?: string;
}

export type PrepJobStatus = "running" | "completed" | "canceled" | "failed";

export interface PrepJob {
  id: string;
  uid: string;
  /** JST date the queue belongs to. */
  queueDate: string;
  status: PrepJobStatus;
  startedAt: string;
  finishedAt?: string;
  /** Upper bound on the AI requests this job may spend, computed before it starts. */
  estimatedRequests: number;
  tasks: PrepTask[];
  message?: string;
  /** Set when the job stopped early because the AI request budget ran out. */
  limitReached?: boolean;
}

/** Body returned by every /api/prepareDailyContent* endpoint. */
export interface PrepJobResponse {
  job: PrepJob | null;
  budget: ThrottleSnapshot;
  /** The button was pressed while a job was already working. */
  alreadyRunning?: boolean;
  /** Set when there was nothing to do, so no job was created. */
  message?: string;
  canceled?: boolean;
}

/** Tasks whose outcome is settled, for progress display. */
export function countFinishedTasks(job: PrepJob): number {
  return job.tasks.filter((t) => t.status !== "pending" && t.status !== "running").length;
}
