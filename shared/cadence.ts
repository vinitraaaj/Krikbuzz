// Leave 400 ms for timer jitter, SQLite writes and event-loop contention.
export const deliveryIntervalMs = 2600;
export function simulatorInterval(requested: number) {
  if (!Number.isFinite(requested) || requested < 1)
    throw new Error('BALL_INTERVAL_MS must be a positive number');
  return Math.min(deliveryIntervalMs, requested);
}
