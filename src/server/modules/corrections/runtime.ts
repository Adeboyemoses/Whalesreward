import { createMailLoop, type MailLoop } from "../admin-access/mail-loop";
import {
  createStorage,
  storageConfig,
  type EvidenceStorage,
} from "../../adapters/storage";
import {
  acquireBackgroundPool,
  registerShutdownTask,
  releaseBackgroundPool,
  unregisterShutdownTask,
} from "../../lib/background-runtime";
import { logger } from "../../lib/logger";
import { createCorrectionsService } from "./service";

const LOOP_KEY = "corrections";
const runtime = globalThis as typeof globalThis & {
  __whrCorrections?: MailLoop;
};

/** Start even when storage configuration is lost: bounded durable attempts must still settle. */
export function startAutomaticCorrections() {
  if (
    process.env.NEXT_PHASE === "phase-production-build" ||
    !process.env.DATABASE_URL
  )
    return;
  if (runtime.__whrCorrections) return runtime.__whrCorrections;
  const pool = acquireBackgroundPool(LOOP_KEY, process.env.DATABASE_URL);
  const storage: EvidenceStorage = {
    read: (...args) => createStorage(storageConfig()).read(...args),
    signPut: (...args) => createStorage(storageConfig()).signPut(...args),
    writeFinal: (...args) => createStorage(storageConfig()).writeFinal(...args),
  };
  const svc = createCorrectionsService({ pool, storage });
  const loop = createMailLoop({
    processNext: async () => ({ processed: await svc.processNext() }),
    close: async () => {
      unregisterShutdownTask(LOOP_KEY);
      await releaseBackgroundPool(LOOP_KEY);
    },
    batchSize: 2,
    batchBudgetMs: 10000,
    report: (counts) => {
      if (counts.processed || counts.errors)
        logger.info({ event: "corrections.validation_batch", ...counts });
    },
  });
  runtime.__whrCorrections = loop;
  registerShutdownTask(LOOP_KEY, {
    stop: () => loop.stop(),
    drainMs: 60000,
  });
  return loop;
}
