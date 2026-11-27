type Point = [latitude: number, longitude: number];

export function animateMapMovement(
  [start, end]: Point[],
  render: (point: Point, finished: boolean) => void,
) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    render(end, true);
    return;
  }

  let started: number | undefined;
  let frame: number;
  render(start, false);
  function advance(now: number) {
    started ??= now;
    const progress = Math.min((now - started) / 850, 1);
    const distance = progress * progress * (3 - 2 * progress);
    render(
      [start[0] + (end[0] - start[0]) * distance, start[1] + (end[1] - start[1]) * distance],
      progress === 1,
    );
    if (progress < 1) frame = requestAnimationFrame(advance);
  }
  frame = requestAnimationFrame(advance);
  return () => cancelAnimationFrame(frame);
}
