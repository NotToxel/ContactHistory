// Session-only, bounded cache. Share in-flight requests, including across views;
// never retain failures. Empty results are useful cached responses too.
export function createLookupCache<T>(ttl: number, capacity = 1000) {
  const entries = new Map<string, { value: T; expires: number }>();
  const pending = new Map<string, Promise<T>>();
  return (key: string, load: () => Promise<T>, refresh = false): Promise<T> => {
    const running = pending.get(key);
    if (running) return running;
    const cached = entries.get(key);
    if (!refresh && cached && cached.expires > Date.now()) {
      entries.delete(key);
      entries.set(key, cached);
      return Promise.resolve(cached.value);
    }
    entries.delete(key);
    const request = Promise.resolve()
      .then(load)
      .then((value) => {
        entries.set(key, { value, expires: Date.now() + ttl });
        while (entries.size > capacity) entries.delete(entries.keys().next().value!);
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}
