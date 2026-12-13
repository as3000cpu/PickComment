/** Fixed-window counter held in memory. Suitable for a single server instance. */
export function rateLimiter(limit: number, windowMs: number, now = Date.now) {
  const seen = new Map<string, { count: number; reset: number }>();
  return (key: string): number => {
    const t = now();
    if (seen.size > 10_000) for (const [k, v] of seen) if (v.reset <= t) seen.delete(k);
    let w = seen.get(key);
    if (!w || w.reset <= t) { w = { count: 0, reset: t + windowMs }; seen.set(key, w); }
    w.count++;
    return w.count <= limit ? 0 : Math.ceil((w.reset - t) / 1000);
  };
}
