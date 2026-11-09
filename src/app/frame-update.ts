/** Collapse pointer bursts into one update per paint; flush the final position on release. */
export function frameUpdate<T>(update: (value: T) => void) {
  let frame: number | undefined;
  let latest: T;
  const flush = () => {
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    frame = undefined;
    update(latest);
  };
  return {
    push(value: T) {
      latest = value;
      if (frame === undefined) frame = requestAnimationFrame(flush);
    },
    flush,
  };
}
