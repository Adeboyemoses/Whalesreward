import { createMailLoop, type MailLoop } from "../admin-access/mail-loop";
import { createReportArtifactStorage } from "../../adapters/report-artifacts";
import {
  acquireBackgroundPool,
  registerShutdownTask,
  releaseBackgroundPool,
  unregisterShutdownTask,
} from "../../lib/background-runtime";
import { logger } from "../../lib/logger";
import { prepareReportExport } from "./exports";

const LOOP_KEY = "reports";
const runtime = globalThis as typeof globalThis & {
  __whrReportExports?: MailLoop;
};

/** Same web-process bounded scheduler as mail; database leases survive restarts. */
export function startAutomaticReportExports() {
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    !process.env.STORAGE_ENDPOINT ||
    !process.env.DATABASE_URL
  )
    return;
  if (runtime.__whrReportExports) return runtime.__whrReportExports;
  const options = { storage: createReportArtifactStorage() };
  const pool = acquireBackgroundPool(LOOP_KEY, process.env.DATABASE_URL);
  const loop = createMailLoop({
    processNext: () => prepareReportExport(pool, options),
    close: async () => {
      unregisterShutdownTask(LOOP_KEY);
      await releaseBackgroundPool(LOOP_KEY);
    },
    batchSize: 2,
    batchBudgetMs: 10000,
    report: (counts) => {
      if (counts.processed || counts.errors)
        logger.info({ event: "reports.exports_batch", ...counts });
    },
  });
  runtime.__whrReportExports = loop;
  registerShutdownTask(LOOP_KEY, {
    stop: () => loop.stop(),
    drainMs: 60000,
  });
  return loop;
}
