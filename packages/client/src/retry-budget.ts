const DEFAULT_RETRY_BUDGET_MS = 5000;

/**
 * Caps the total time spent waiting to retry, across every request that shares the budget.
 * Share one per render so a rate-limited page can't stall on retries.
 */
export class RetryBudget {
  constructor(private remainingMs: number = DEFAULT_RETRY_BUDGET_MS) {}

  // Reserves a wait of `ms`, or returns false when the budget can't cover it.
  take(ms: number): boolean {
    if (ms > this.remainingMs) {
      return false;
    }

    this.remainingMs -= ms;

    return true;
  }
}
