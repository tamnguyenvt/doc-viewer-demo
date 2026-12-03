import {
  BrokenCircuitError,
  type CircuitBreakerPolicy,
  CircuitState,
  ConsecutiveBreaker,
  circuitBreaker,
  handleAll,
  TaskCancelledError,
} from "cockatiel";
import { CircuitBreakerFault } from "../domain/models/lib.fault";

/** A circuit breaker of one instance over one thing it guards, cockatiel's: closed, it counts the failures in a row and opens at `openingFailureCount`; open, it lets no call through for `openMs`; then half-open, it lets one trial call through, whose answer closes it and whose failure opens it again. Its state is this instance's alone; each time a call opens it, `onOpened` is told. */
export class CircuitBreaker {
  /** The key of what it guards, named in what it raises. */
  readonly breakerKey: string;
  /** The failures in a row that open it. */
  readonly openingFailureCount: number;
  /** How long it stays open. */
  readonly openMs: number;
  readonly #circuitBreakerPolicy: CircuitBreakerPolicy;
  /** When it last opened, by `Date.now()`, as cockatiel times its own opening. */
  #openedAtMs = 0;

  constructor(
    breakerKey: string,
    { openingFailureCount, openMs }: { openingFailureCount: number; openMs: number },
    onOpened: () => void = () => {},
  ) {
    this.breakerKey = breakerKey;
    this.openingFailureCount = openingFailureCount;
    this.openMs = openMs;
    this.#circuitBreakerPolicy = circuitBreaker(handleAll, {
      halfOpenAfter: openMs,
      breaker: new ConsecutiveBreaker(openingFailureCount),
    });
    this.#circuitBreakerPolicy.onBreak(() => {
      this.#openedAtMs = Date.now();
      onOpened();
    });
  }

  /** Raises at once the `CircuitBreakerFault` `execute` would, where the breaker is open and its `openMs` not yet over, so a caller learns it before doing anything for its call; closed, half-open or due for its trial, it lets the caller go on. */
  throwIfOpen(): void {
    if (
      this.#circuitBreakerPolicy.state === CircuitState.Open &&
      Date.now() - this.#openedAtMs < this.openMs
    ) {
      throw new CircuitBreakerFault({
        message: `The circuit breaker of ${this.breakerKey} let no call through: it is open.`,
        fix: `Check why what the breaker of ${this.breakerKey} guards keeps failing.`,
      });
    }
  }

  /** Runs `guardedCall` where the breaker lets it through — closed, or half-open as its one trial — counting how it ends, whatever the breaker became meanwhile: one ending in an answer gives it to its caller and counts the failures from none, one failing counts as any failure, opening it again — half-open too — once the failures in a row reach `openingFailureCount`; open, raises at once; with its trial on its way, holds the call until the trial ends, then runs it if the trial answered and raises if it failed; what the call raised raised as it is, and what cockatiel raises of its own — letting it not through — as a `CircuitBreakerFault`. */
  async execute<CallResult>(guardedCall: () => Promise<CallResult>): Promise<CallResult> {
    try {
      return await this.#circuitBreakerPolicy.execute(guardedCall);
    } catch (executeError) {
      // cockatiel's own errors share no base: the breaker open (or isolated, its subclass), or a held call cancelled
      if (
        executeError instanceof BrokenCircuitError ||
        executeError instanceof TaskCancelledError
      ) {
        throw new CircuitBreakerFault({
          message: `The circuit breaker of ${this.breakerKey} let no call through: ${executeError.message}`,
          fix: `Check why what the breaker of ${this.breakerKey} guards keeps failing.`,
          cause: executeError,
        });
      }
      throw executeError;
    }
  }
}

/** The circuit breakers of one instance, one for each key it guards, all opening alike: one is made the first time its key is asked for, so no key is left without one; `onCircuitBreakerOpened` told each time one opens. */
export class MemoizedCircuitBreakers {
  readonly #circuitBreakerOptions: ConstructorParameters<typeof CircuitBreaker>[1];
  readonly #onCircuitBreakerOpened: (breakerKey: string) => void;
  readonly #circuitBreakerByKey = new Map<string, CircuitBreaker>();

  constructor(
    circuitBreakerOptions: ConstructorParameters<typeof CircuitBreaker>[1],
    {
      onCircuitBreakerOpened = () => {},
    }: { onCircuitBreakerOpened?: (breakerKey: string) => void } = {},
  ) {
    this.#circuitBreakerOptions = circuitBreakerOptions;
    this.#onCircuitBreakerOpened = onCircuitBreakerOpened;
  }

  /** The breaker of `breakerKey`, made where none is held yet. */
  findOrCreateCircuitBreaker(breakerKey: string): CircuitBreaker {
    const heldCircuitBreaker = this.#circuitBreakerByKey.get(breakerKey);
    if (heldCircuitBreaker !== undefined) {
      return heldCircuitBreaker;
    }
    const createdCircuitBreaker = new CircuitBreaker(breakerKey, this.#circuitBreakerOptions, () =>
      this.#onCircuitBreakerOpened(breakerKey),
    );
    this.#circuitBreakerByKey.set(breakerKey, createdCircuitBreaker);
    return createdCircuitBreaker;
  }
}
