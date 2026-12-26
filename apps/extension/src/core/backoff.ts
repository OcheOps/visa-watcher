export const MAX_DELAY_MIN = 60;
export const MIN_INTERVAL_MIN = 1;

/**
 * Delay before the next refresh: the configured interval, doubled for each consecutive
 * failure, capped at an hour, with ±10% jitter so tabs don't all reload together.
 */
export function nextDelayMs(intervalMin: number, consecutiveFailures: number, random: () => number = Math.random): number {
  const base = Math.max(MIN_INTERVAL_MIN, intervalMin);
  const minutes = Math.min(MAX_DELAY_MIN, base * 2 ** Math.max(0, consecutiveFailures));
  const jitter = 1 + (random() * 0.2 - 0.1);
  return Math.round(minutes * 60_000 * jitter);
}
