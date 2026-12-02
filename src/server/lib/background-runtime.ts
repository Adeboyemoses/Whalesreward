import pg from "pg";
import { logger } from "./logger";

export type ShutdownSignal = "SIGTERM" | "SIGINT";

export type ShutdownTask = {
  stop: () => Promise<void>;
  drainMs: number;
  onTimeout?: () => void;
};

type SharedPoolState = {
  pool: pg.Pool;
  owners: Set<string>;
};

type RawListeners = ReturnType<typeof process.rawListeners>;

type ShutdownCoordinatorState = {
  tasks: Map<string, ShutdownTask>;
  prior: Record<ShutdownSignal, RawListeners>;
  handlers: Record<ShutdownSignal, NodeJS.SignalsListener>;
  draining: boolean;
};

const globals = globalThis as typeof globalThis & {
  __whrBackgroundPool?: SharedPoolState;
  __whrShutdown?: ShutdownCoordinatorState;
};

const SIGNALS: readonly ShutdownSignal[] = ["SIGTERM", "SIGINT"];

/**
 * Acquires the single shared bounded pg.Pool used by non-mail background
 * loops (cards, reports, corrections, duplicates), keeping them isolated
 * from request and health pools while capping total background connections.
 */
export function acquireBackgroundPool(
  key: string,
  connectionString: string,
): pg.Pool {
  let state = globals.__whrBackgroundPool;
  if (!state) {
    const pool = new pg.Pool({
      connectionString,
      max: 3,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      query_timeout: 11000,
      idleTimeoutMillis: 10000,
      idle_in_transaction_session_timeout: 60000,
      allowExitOnIdle: true,
    });
    pool.on("error", () =>
      logger.error({ event: "background.pool_failed" }),
    );
    state = { pool, owners: new Set() };
    globals.__whrBackgroundPool = state;
  }
  state.owners.add(key);
  return state.pool;
}

/**
 * Releases a loop's hold on the shared background pool and ends the pool once
 * the last active loop releases.
 */
export async function releaseBackgroundPool(key: string): Promise<void> {
  const state = globals.__whrBackgroundPool;
  if (!state) return;
  state.owners.delete(key);
  if (state.owners.size === 0) {
    globals.__whrBackgroundPool = undefined;
    await state.pool.end();
  }
}

/**
 * Registers a loop shutdown callback under a single process-wide SIGTERM/SIGINT
 * coordinator so all background loops drain in parallel under one deadline
 * before forwarding the signal once to any pre-existing Next.js/process listeners.
 */
export function registerShutdownTask(key: string, task: ShutdownTask): void {
  let state = globals.__whrShutdown;
  if (!state) {
    const makeHandler =
      (signal: ShutdownSignal): NodeJS.SignalsListener =>
      () => {
        const current = globals.__whrShutdown;
        if (!current || current.draining) return;
        current.draining = true;
        const tasks = [...current.tasks.values()];
        const pending = new Set(tasks);
        const deadlineMs = tasks.reduce(
          (max, entry) => Math.max(max, entry.drainMs),
          30000,
        );
        const deadline = setTimeout(() => {
          for (const entry of pending) {
            try {
              entry.onTimeout?.();
            } catch {
              /* Timeout telemetry must not mask nonzero exit. */
            }
          }
          process.exit(1);
        }, deadlineMs);
        void Promise.allSettled(
          tasks.map((entry) => {
            let p: Promise<void>;
            try {
              p = Promise.resolve(entry.stop());
            } catch (error) {
              p = Promise.reject(error);
            }
            return p.finally(() => {
              pending.delete(entry);
            });
          }),
        ).then(
          (results) => {
            clearTimeout(deadline);
            const failed = results.some((r) => r.status === "rejected");
            if (failed) {
              process.exit(1);
              return;
            }
            const priorListeners = current.prior[signal];
            current.tasks.clear();
            for (const s of SIGNALS) {
              process.removeListener(s, current.handlers[s]);
            }
            globals.__whrShutdown = undefined;
            if (!priorListeners.length) {
              process.exit(signal === "SIGTERM" ? 143 : 130);
              return;
            }
            for (const listener of priorListeners) {
              Reflect.apply(listener, process, [signal]);
            }
          },
        );
      };
    state = {
      tasks: new Map(),
      prior: { SIGTERM: [], SIGINT: [] },
      handlers: {
        SIGTERM: makeHandler("SIGTERM"),
        SIGINT: makeHandler("SIGINT"),
      },
      draining: false,
    };
    globals.__whrShutdown = state;
  }

  state.tasks.set(key, task);
  for (const signal of SIGNALS) {
    const existing = process.rawListeners(signal);
    const attached = existing.includes(state.handlers[signal]);
    const others = existing.filter(
      (listener) => listener !== state.handlers[signal],
    );
    if (!attached || others.length > 0) {
      if (!attached) {
        state.draining = false;
        state.prior[signal] = others;
      } else {
        state.prior[signal].push(...others);
      }
      for (const listener of others) {
        process.removeListener(signal, listener as NodeJS.SignalsListener);
      }
      if (!attached) {
        process.on(signal, state.handlers[signal]);
      }
    }
  }
}

/**
 * Unregisters a shutdown task and restores the original process signal
 * listeners once no registered tasks remain.
 */
export function unregisterShutdownTask(key: string): void {
  const state = globals.__whrShutdown;
  if (!state) return;
  state.tasks.delete(key);
  if (state.tasks.size === 0 && !state.draining) {
    for (const signal of SIGNALS) {
      process.removeListener(signal, state.handlers[signal]);
      for (const listener of state.prior[signal]) {
        process.on(signal, listener as NodeJS.SignalsListener);
      }
    }
    globals.__whrShutdown = undefined;
  }
}
