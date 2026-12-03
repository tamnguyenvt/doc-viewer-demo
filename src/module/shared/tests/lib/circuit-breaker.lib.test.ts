import { jest } from "@jest/globals";
import { FailedSourceApiFault } from "../../domain/models/adapter.fault";
import { CircuitBreakerFault } from "../../domain/models/lib.fault";
import { type CircuitBreaker, MemoizedCircuitBreakers } from "../../lib/circuit-breaker.lib";

const FAILED_AT = new Date("2026-12-01T10:00:00.000Z");

const OPEN_UNTIL = new Date(FAILED_AT.getTime() + 30_000);

const CIRCUIT_BREAKER_OPTIONS = { openingFailureCount: 2, openMs: 30_000 };

/** cockatiel reads `Date.now()`: only the date is faked, the timers run as they do. */
const DATE_ONLY_FAKE_TIMERS = {
  now: FAILED_AT,
  doNotFake: [
    "hrtime",
    "nextTick",
    "performance",
    "queueMicrotask",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "requestIdleCallback",
    "cancelIdleCallback",
    "setImmediate",
    "clearImmediate",
    "setInterval",
    "clearInterval",
    "setTimeout",
    "clearTimeout",
  ],
} satisfies Parameters<typeof jest.useFakeTimers>[0];

/** Runs a call that fails through the breaker, answering what it raised. */
function executeFailingCall(circuitBreaker: CircuitBreaker): Promise<unknown> {
  return circuitBreaker
    .execute(() =>
      Promise.reject(new FailedSourceApiFault({ message: "The source failed.", fix: "…" })),
    )
    .catch((executeError: unknown) => executeError);
}

describe("MemoizedCircuitBreakers", () => {
  beforeEach(() => jest.useFakeTimers(DATE_ONLY_FAKE_TIMERS));
  afterEach(() => jest.useRealTimers());

  it("makes one breaker for each key, held from then on", () => {
    const memoizedCircuitBreakers = new MemoizedCircuitBreakers(CIRCUIT_BREAKER_OPTIONS);

    const salesCircuitBreaker = memoizedCircuitBreakers.findOrCreateCircuitBreaker("sales");

    expect(memoizedCircuitBreakers.findOrCreateCircuitBreaker("sales")).toBe(salesCircuitBreaker);
    expect(memoizedCircuitBreakers.findOrCreateCircuitBreaker("service")).not.toBe(
      salesCircuitBreaker,
    );
  });

  it("opens a breaker at its failures in a row, lets one trial through once its open time is over, holding every other call until it answers, and closes it then", async () => {
    const circuitBreaker = new MemoizedCircuitBreakers(
      CIRCUIT_BREAKER_OPTIONS,
    ).findOrCreateCircuitBreaker("sales");
    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);

    const openError = await executeFailingCall(circuitBreaker);
    jest.setSystemTime(OPEN_UNTIL);
    let answerTrialCall: (answer: string) => void = () => {};
    const trialCallPromise = circuitBreaker.execute(
      () => new Promise<string>((resolve) => (answerTrialCall = resolve)),
    );
    let isSameTimeCallSent = false;
    const sameTimeCallPromise = circuitBreaker.execute(async () => {
      isSameTimeCallSent = true;
      return "asked once the trial answered";
    });
    await new Promise(setImmediate);
    const isSameTimeCallSentBeforeTrialAnswer = isSameTimeCallSent;
    answerTrialCall("answered");

    expect(openError).toEqual(
      expect.objectContaining({
        name: "CircuitBreakerFault",
        message: expect.stringContaining("sales"),
      }),
    );
    expect(isSameTimeCallSentBeforeTrialAnswer).toBe(false);
    expect(await trialCallPromise).toBe("answered");
    expect(await sameTimeCallPromise).toBe("asked once the trial answered");
  });

  it("refuses every call held on a trial once the trial fails", async () => {
    const circuitBreaker = new MemoizedCircuitBreakers(
      CIRCUIT_BREAKER_OPTIONS,
    ).findOrCreateCircuitBreaker("sales");
    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);
    jest.setSystemTime(OPEN_UNTIL);
    let failTrialCall: (callError: Error) => void = () => {};
    const trialCallPromise = circuitBreaker
      .execute(() => new Promise<string>((_resolve, reject) => (failTrialCall = reject)))
      .catch((executeError: unknown) => executeError);
    const sameTimeCallPromise = executeFailingCall(circuitBreaker);

    failTrialCall(new FailedSourceApiFault({ message: "The source failed its trial.", fix: "…" }));

    expect(await trialCallPromise).toEqual(
      new FailedSourceApiFault({ message: "The source failed its trial.", fix: "…" }),
    );
    expect(await sameTimeCallPromise).toBeInstanceOf(CircuitBreakerFault);
  });

  it("gives a call that began before the breaker opened its answer all the same, the breaker staying open for the calls after it", async () => {
    const circuitBreaker = new MemoizedCircuitBreakers(
      CIRCUIT_BREAKER_OPTIONS,
    ).findOrCreateCircuitBreaker("sales");
    let answerLateCall: (answer: string) => void = () => {};
    const lateCallPromise = circuitBreaker.execute(
      () => new Promise<string>((resolve) => (answerLateCall = resolve)),
    );
    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);

    answerLateCall("answered late");

    expect(await lateCallPromise).toBe("answered late");
    expect(await executeFailingCall(circuitBreaker)).toBeInstanceOf(CircuitBreakerFault);
  });

  it("opens the breaker again for a call that began before it opened, failing while it is half-open, as a trial would, its trial's answer given all the same", async () => {
    const circuitBreaker = new MemoizedCircuitBreakers(
      CIRCUIT_BREAKER_OPTIONS,
    ).findOrCreateCircuitBreaker("sales");
    let failLateCall: (callError: Error) => void = () => {};
    const lateCallPromise = circuitBreaker
      .execute(() => new Promise<string>((_resolve, reject) => (failLateCall = reject)))
      .catch((executeError: unknown) => executeError);
    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);
    jest.setSystemTime(OPEN_UNTIL);
    let answerTrialCall: (answer: string) => void = () => {};
    const trialCallPromise = circuitBreaker.execute(
      () => new Promise<string>((resolve) => (answerTrialCall = resolve)),
    );

    failLateCall(new FailedSourceApiFault({ message: "The source failed late.", fix: "…" }));
    const lateCallError = await lateCallPromise;
    answerTrialCall("answered");

    expect(lateCallError).toEqual(
      new FailedSourceApiFault({ message: "The source failed late.", fix: "…" }),
    );
    expect(await trialCallPromise).toBe("answered");
    expect(await executeFailingCall(circuitBreaker)).toBeInstanceOf(CircuitBreakerFault);
  });

  it("tells onCircuitBreakerOpened each time a breaker opens", async () => {
    const openedBreakerKeys: string[] = [];
    const circuitBreaker = new MemoizedCircuitBreakers(CIRCUIT_BREAKER_OPTIONS, {
      onCircuitBreakerOpened: (breakerKey) => openedBreakerKeys.push(breakerKey),
    }).findOrCreateCircuitBreaker("sales");

    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);
    await executeFailingCall(circuitBreaker);
    jest.setSystemTime(OPEN_UNTIL);
    await executeFailingCall(circuitBreaker);

    expect(openedBreakerKeys).toEqual(["sales", "sales"]);
  });

  it("raises what the call raised as it is, a fault or not, the breaker's own refusal alone as a CircuitBreakerFault", async () => {
    const circuitBreaker = new MemoizedCircuitBreakers(
      CIRCUIT_BREAKER_OPTIONS,
    ).findOrCreateCircuitBreaker("sales");
    const callFault = new FailedSourceApiFault({ message: "The source failed.", fix: "…" });

    const domainCallError = await circuitBreaker
      .execute(() => Promise.reject(callFault))
      .catch((executeError: unknown) => executeError);
    const otherCallError = await circuitBreaker
      .execute(() => Promise.reject(new TypeError("Not a fault.")))
      .catch((executeError: unknown) => executeError);

    expect(domainCallError).toBe(callFault);
    expect(otherCallError).toEqual(new TypeError("Not a fault."));
    expect(otherCallError).not.toBeInstanceOf(CircuitBreakerFault);
  });
});
