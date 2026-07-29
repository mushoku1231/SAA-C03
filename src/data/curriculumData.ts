/**
 * Compatibility re-export.
 *
 * The curriculum now lives in src/shared/curriculum.ts so that server.ts can
 * import the same definition -- it used to keep its own copy with a different
 * theme rotation, and the two disagreed about what each session covers.
 *
 * Existing client imports (`from "./data/curriculumData"`) keep working.
 */
export type { SessionMeta } from "../shared/curriculum";
export {
  ALL_250_SESSIONS,
  THEME_TEMPLATES,
  DOMAIN_DISTRIBUTION,
  TOTAL_SESSIONS,
  getSession,
} from "../shared/curriculum";
