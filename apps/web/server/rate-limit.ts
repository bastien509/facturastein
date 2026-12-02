// Per-key sliding-window rate limiter with bounded memory (security pass 2026-12-02).
// The key table is capped: keys whose last hit is outside the window are swept, and past `maxKeys`
// the least recently hit key is dropped. Each key keeps at most max + 1 timestamps.

export interface RateLimitOptions {
  max: number;
  windowMs: number;
  /** Most keys (client addresses) kept at once. Default 10,000. */
  maxKeys?: number;
}

export interface RateLimiter {
  /** Records a hit for `key`; true when the key is over its limit. */
  hit(key: string): boolean;
  /** Number of keys currently tracked. */
  readonly size: number;
}

export const DEFAULT_MAX_KEYS = 10_000;

export function createRateLimiter(opts: RateLimitOptions, clock: () => number = Date.now): RateLimiter {
  const maxKeys = opts.maxKeys ?? DEFAULT_MAX_KEYS;
  // Insertion order = least recently hit first: every hit deletes and re-inserts its key.
  const hits = new Map<string, number[]>();
  return {
    hit(key) {
      const t = clock();
      for (const [k, times] of hits) {
        if (t - times[times.length - 1]! < opts.windowMs) break;
        hits.delete(k);
      }
      const recent = (hits.get(key) ?? []).filter((x) => t - x < opts.windowMs);
      recent.push(t);
      if (recent.length > opts.max + 1) recent.splice(0, recent.length - (opts.max + 1));
      hits.delete(key);
      hits.set(key, recent);
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value!);
      return recent.length > opts.max;
    },
    get size() {
      return hits.size;
    },
  };
}
