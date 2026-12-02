import { createMailLoop, type MailLoop } from "../admin-access/mail-loop";
import { createCardArtifactStorage } from "../../adapters/card-artifacts";
import {
  acquireBackgroundPool,
  registerShutdownTask,
  releaseBackgroundPool,
  unregisterShutdownTask,
} from "../../lib/background-runtime";
import { logger } from "../../lib/logger";
import { cardOptions } from "./config";
import { prepareCardExport } from "./exports";

const LOOP_KEY = "cards";
const runtime = globalThis as typeof globalThis & {
  __whrCardExports?: MailLoop;
};

/** Same web-process bounded scheduler as mail; database leases survive restarts. */
export function startAutomaticCardExports() {
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    !process.env.STORAGE_ENDPOINT ||
    !process.env.DATABASE_URL
  )
    return;
  if (runtime.__whrCardExports) return runtime.__whrCardExports;
  const options = { ...cardOptions(), storage: createCardArtifactStorage() };
  const pool = acquireBackgroundPool(LOOP_KEY, process.env.DATABASE_URL);
  const loop = createMailLoop({
    processNext: () => prepareCardExport(pool, options),
    close: async () => {
      unregisterShutdownTask(LOOP_KEY);
      await releaseBackgroundPool(LOOP_KEY);
    },
    batchSize: 2,
    batchBudgetMs: 10000,
    report: (counts) => {
      if (counts.processed || counts.errors)
        logger.info({ event: "cards.exports_batch", ...counts });
    },
  });
  runtime.__whrCardExports = loop;
  registerShutdownTask(LOOP_KEY, {
    stop: () => loop.stop(),
    drainMs: 60000,
  });
  return loop;
}
