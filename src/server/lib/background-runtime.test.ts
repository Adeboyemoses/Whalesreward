import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  poolCtor: vi.fn(),
  end: vi.fn(async () => {}),
}));

vi.mock("pg", () => ({
  default: {
    Pool: class extends EventEmitter {
      constructor(options: unknown) {
        super();
        fake.poolCtor(options, this);
      }
      end() {
        return fake.end();
      }
    },
  },
}));

import {
  acquireBackgroundPool,
  registerShutdownTask,
  releaseBackgroundPool,
  unregisterShutdownTask,
} from "./background-runtime";
import { createLogger, logger } from "./logger";

const globals = globalThis as typeof globalThis & {
  __whrBackgroundPool?: unknown;
  __whrShutdown?: unknown;
};

let savedSignals: Map<"SIGTERM" | "SIGINT", ReturnType<typeof process.rawListeners>>;

beforeEach(() => {
  vi.useFakeTimers();
  fake.poolCtor.mockClear();
  fake.end.mockClear().mockResolvedValue(undefined);
  savedSignals = new Map(
    (["SIGTERM", "SIGINT"] as const).map((signal) => [
      signal,
      process.rawListeners(signal),
    ]),
  );
  process.removeAllListeners("SIGTERM");
  process.removeAllListeners("SIGINT");
  delete globals.__whrBackgroundPool;
  delete globals.__whrShutdown;
});

afterEach(() => {
  delete globals.__whrBackgroundPool;
  delete globals.__whrShutdown;
  for (const [signal, listeners] of savedSignals) {
    process.removeAllListeners(signal);
    for (const listener of listeners) {
      process.on(signal, listener as NodeJS.SignalsListener);
    }
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("background-runtime shared pool and unified shutdown", () => {
  it("shares one max-3 pool across loops and closes it only on final release", async () => {
    const dbUrl = "postgresql://whr:whr@127.0.0.1:5432/fictional";
    const cardsPool = acquireBackgroundPool("cards", dbUrl);
    const reportsPool = acquireBackgroundPool("reports", dbUrl);
    const correctionsPool = acquireBackgroundPool("corrections", dbUrl);
    const duplicatesPool = acquireBackgroundPool("duplicates", dbUrl);

    expect(cardsPool).toBe(reportsPool);
    expect(cardsPool).toBe(correctionsPool);
    expect(cardsPool).toBe(duplicatesPool);
    expect(fake.poolCtor).toHaveBeenCalledTimes(1);
    expect(fake.poolCtor.mock.calls[0]?.[0]).toMatchObject({
      connectionString: dbUrl,
      max: 3,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      query_timeout: 11000,
      idleTimeoutMillis: 10000,
      idle_in_transaction_session_timeout: 60000,
      allowExitOnIdle: true,
    });

    await releaseBackgroundPool("cards");
    await releaseBackgroundPool("reports");
    await releaseBackgroundPool("corrections");
    expect(fake.end).not.toHaveBeenCalled();

    await releaseBackgroundPool("duplicates");
    expect(fake.end).toHaveBeenCalledTimes(1);

    // A subsequent acquire creates a fresh pool after full release.
    acquireBackgroundPool("cards", dbUrl);
    expect(fake.poolCtor).toHaveBeenCalledTimes(2);
    await releaseBackgroundPool("cards");
  });

  it("emits allowlisted background.pool_failed without raw error details or suppression", async () => {
    const lines: string[] = [];
    const realLogger = createLogger({
      write: (line) => {
        lines.push(line);
      },
    });
    realLogger.error({
      event: "background.pool_failed",
      token: "secret-pool-token",
    });
    const parsed = JSON.parse(lines.join("")) as { event: string };
    expect(parsed.event).toBe("background.pool_failed");
    expect(lines.join("")).not.toContain("secret-pool-token");

    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    const pool = acquireBackgroundPool(
      "cards",
      "postgresql://whr:supersecret@127.0.0.1:5432/fictional",
    ) as unknown as EventEmitter;
    pool.emit("error", new Error("connection password supersecret leaked"));

    expect(errorSpy).toHaveBeenCalledExactlyOnceWith({
      event: "background.pool_failed",
    });
    await releaseBackgroundPool("cards");
  });

  it.each(["SIGTERM", "SIGINT"] as const)(
    "drains multiple registered tasks in parallel on %s and ignores duplicate signals",
    async (signal) => {
      const prior = vi.fn(function (this: unknown, received: unknown) {
        expect(this).toBe(process);
        expect(received).toBe(signal);
      });
      process.once(signal, prior);

      let finishA!: () => void;
      let finishB!: () => void;
      const stopA = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishA = resolve;
          }),
      );
      const stopB = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishB = resolve;
          }),
      );

      registerShutdownTask("cards", { stop: stopA, drainMs: 60000 });
      registerShutdownTask("mail", { stop: stopB, drainMs: 30000 });

      // Only one coordinator listener per signal should be attached.
      expect(process.rawListeners(signal)).toHaveLength(1);

      process.emit(signal, signal);
      process.emit(signal, signal);

      // Both tasks begin draining concurrently before either finishes.
      expect(stopA).toHaveBeenCalledTimes(1);
      expect(stopB).toHaveBeenCalledTimes(1);
      expect(prior).not.toHaveBeenCalled();

      finishA();
      await vi.advanceTimersByTimeAsync(0);
      expect(prior).not.toHaveBeenCalled();

      finishB();
      await vi.advanceTimersByTimeAsync(0);
      expect(prior).toHaveBeenCalledTimes(1);
    },
  );

  it("re-attaches after signal listeners are cleared and captures listeners added between registrations", async () => {
    const firstPrior = vi.fn();
    process.on("SIGTERM", firstPrior);
    registerShutdownTask("cards", { stop: async () => {}, drainMs: 60000 });

    // Simulate a test harness clearing process signal listeners between runs.
    process.removeAllListeners("SIGTERM");
    const wipedReplacement = vi.fn();
    process.on("SIGTERM", wipedReplacement);

    registerShutdownTask("reports", { stop: async () => {}, drainMs: 60000 });
    expect(process.rawListeners("SIGTERM")).toHaveLength(1);

    // An external listener added after registration is captured on the next registration.
    const lateListener = vi.fn();
    process.on("SIGTERM", lateListener);
    registerShutdownTask("duplicates", { stop: async () => {}, drainMs: 60000 });
    expect(process.rawListeners("SIGTERM")).toHaveLength(1);

    process.emit("SIGTERM", "SIGTERM");
    await vi.advanceTimersByTimeAsync(0);

    expect(firstPrior).not.toHaveBeenCalled();
    expect(wipedReplacement).toHaveBeenCalledExactlyOnceWith("SIGTERM");
    expect(lateListener).toHaveBeenCalledExactlyOnceWith("SIGTERM");
  });

  it("invokes onTimeout only for unsettled tasks and exits 1 when drainMs expires", async () => {
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);
    const settledTimeout = vi.fn();
    const hungTimeout = vi.fn();

    registerShutdownTask("mail", {
      stop: async () => {},
      drainMs: 30000,
      onTimeout: settledTimeout,
    });
    registerShutdownTask("cards", {
      stop: () => new Promise<void>(() => {}),
      drainMs: 60000,
      onTimeout: hungTimeout,
    });

    process.emit("SIGTERM", "SIGTERM");
    // Flush mail's resolved stop() promise so it leaves the pending set.
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(60000);
    expect(settledTimeout).not.toHaveBeenCalled();
    expect(hungTimeout).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("exits 1 without calling prior listeners when a shutdown task rejects", async () => {
    const prior = vi.fn();
    process.on("SIGTERM", prior);
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);

    registerShutdownTask("mail", {
      stop: async () => {
        throw new Error("boom");
      },
      drainMs: 30000,
    });

    process.emit("SIGTERM", "SIGTERM");
    await vi.advanceTimersByTimeAsync(0);

    expect(exitSpy).toHaveBeenCalledExactlyOnceWith(1);
    expect(prior).not.toHaveBeenCalled();
  });

  it.each([
    ["SIGTERM", 143],
    ["SIGINT", 130],
  ] as const)(
    "exits %i on %s when no prior signal listeners exist",
    async (signal, code) => {
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as never);

      registerShutdownTask("cards", { stop: async () => {}, drainMs: 60000 });
      process.emit(signal, signal);
      await vi.advanceTimersByTimeAsync(0);

      expect(exitSpy).toHaveBeenCalledExactlyOnceWith(code);
    },
  );

  it("restores original signal listeners once all tasks unregister", () => {
    const originalTerm = vi.fn();
    const originalInt = vi.fn();
    process.on("SIGTERM", originalTerm);
    process.on("SIGINT", originalInt);

    registerShutdownTask("cards", { stop: async () => {}, drainMs: 60000 });
    registerShutdownTask("reports", { stop: async () => {}, drainMs: 60000 });
    expect(process.rawListeners("SIGTERM")).toHaveLength(1);
    expect(process.rawListeners("SIGINT")).toHaveLength(1);

    unregisterShutdownTask("cards");
    expect(process.rawListeners("SIGTERM")).toHaveLength(1);

    unregisterShutdownTask("reports");
    expect(process.rawListeners("SIGTERM")).toEqual([originalTerm]);
    expect(process.rawListeners("SIGINT")).toEqual([originalInt]);
  });
});
