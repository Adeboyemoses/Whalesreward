import pg from "pg";
import {
  registerShutdownTask,
  unregisterShutdownTask,
} from "../../lib/background-runtime";
import { logger } from "../../lib/logger";
import { emailConfig } from "../../adapters/email-config";
import { adminConfig } from "./config";
import { processMail } from "./mail";
import { createMailLoop, MAIL_LOOP_POLICY, type MailLoop } from "./mail-loop";

const LOOP_KEY = "mail";

type RuntimeState = { loop: MailLoop; draining: boolean };
const runtime = globalThis as typeof globalThis & {
  __whrAutomaticAdminMail?: RuntimeState;
  __whrAutomaticAdminMailStartupLogged?: boolean;
};

/** Explicit provider opt-in, no work during build and one loop across module reloads. */
export function startAutomaticAdminMail() {
  const disabled =
    process.env.NEXT_PHASE === "phase-production-build"
      ? "build_phase"
      : process.env.WHR_ENV === "production" ||
          (!process.env.WHR_ENV && process.env.NODE_ENV === "production")
        ? "production"
        : !process.env.EMAIL_PROVIDER
          ? "provider_unset"
          : process.env.EMAIL_PROVIDER === "noop"
            ? "noop"
            : undefined;
  if (disabled) {
    if (!runtime.__whrAutomaticAdminMailStartupLogged) {
      runtime.__whrAutomaticAdminMailStartupLogged = true;
      logger.info({ event: "email.loop_disabled", reason: disabled });
    }
    return;
  }
  if (runtime.__whrAutomaticAdminMail)
    return runtime.__whrAutomaticAdminMail.loop;
  emailConfig();
  const config = adminConfig();
  if (!process.env.DATABASE_URL)
    throw new Error("Mail worker configuration is invalid");
  // Separate from both request, health and shared background pools; outage cannot exhaust mail slots.
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
    query_timeout: 6000,
    idleTimeoutMillis: 10000,
    idle_in_transaction_session_timeout: 10000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => logger.error({ event: "email.loop_pool", errors: 1 }));
  const loop = createMailLoop({
    processNext: () => processMail(pool, config),
    close: async () => {
      unregisterShutdownTask(LOOP_KEY);
      await pool.end();
    },
    report: (counts) => {
      if (counts.processed || counts.errors)
        logger.info({ event: "email.loop_batch", ...counts });
    },
  });
  const state = { loop, draining: false };
  runtime.__whrAutomaticAdminMail = state;
  registerShutdownTask(LOOP_KEY, {
    drainMs: MAIL_LOOP_POLICY.drainMs,
    onTimeout: () => logger.error({ event: "email.loop_shutdown", errors: 1 }),
    stop: async () => {
      state.draining = true;
      try {
        await state.loop.stop();
        logger.info({ event: "email.loop_shutdown", errors: 0 });
      } catch (error) {
        logger.error({ event: "email.loop_shutdown", errors: 1 });
        throw error;
      }
    },
  });
  if (!runtime.__whrAutomaticAdminMailStartupLogged) {
    runtime.__whrAutomaticAdminMailStartupLogged = true;
    logger.info({ event: "email.loop_started" });
  }
  return loop;
}
