import { createMailLoop, type MailLoop } from "../admin-access/mail-loop";
import {
  acquireBackgroundPool,
  registerShutdownTask,
  releaseBackgroundPool,
  unregisterShutdownTask,
} from "../../lib/background-runtime";
import { logger } from "../../lib/logger";
import { runDuplicateBatch } from "./service";

const LOOP_KEY = "duplicates";
const runtime = globalThis as typeof globalThis & {
  __whrDuplicates?: MailLoop;
};

/** Durable scans resume after restarts; failures never run on the settlement response path. */
export function startAutomaticDuplicates() {
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    !process.env.DATABASE_URL
  )
    return;
  if (runtime.__whrDuplicates) return runtime.__whrDuplicates;
  const pool = acquireBackgroundPool(LOOP_KEY, process.env.DATABASE_URL);
  const loop = createMailLoop({
    processNext: async () => ({ processed: await runDuplicateBatch(pool) }),
    close: async () => {
      unregisterShutdownTask(LOOP_KEY);
      await releaseBackgroundPool(LOOP_KEY);
    },
    batchSize: 2,
    batchBudgetMs: 10000,
    report: (counts) => {
      if (counts.processed || counts.errors)
        logger.info({ event: "duplicates.validation_batch", ...counts });
    },
  });
  runtime.__whrDuplicates = loop;
  registerShutdownTask(LOOP_KEY, {
    stop: () => loop.stop(),
    drainMs: 60000,
  });
  return loop;
}
