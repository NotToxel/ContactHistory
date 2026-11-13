import { expect, it, mock } from 'bun:test';
import { handleSnapshotPointerDown } from '../src/app/actions/search-events';

it('dismisses the snapshot picker on outside pointer input without consuming that input', () => {
  const ctx = { showSnapshotDropdown: true };
  const preventDefault = mock(() => {}),
    stopPropagation = mock(() => {});
  handleSnapshotPointerDown.call(ctx, {
    target: { closest: () => null },
    preventDefault,
    stopPropagation,
  } as unknown as PointerEvent);
  expect(ctx.showSnapshotDropdown).toBe(false);
  expect(preventDefault).not.toHaveBeenCalled();
  expect(stopPropagation).not.toHaveBeenCalled();
});

it('keeps the picker open for its own snapshot options and toggle button', () => {
  const ctx = { showSnapshotDropdown: true };
  handleSnapshotPointerDown.call(ctx, {
    target: { closest: () => ({}) },
  } as unknown as PointerEvent);
  expect(ctx.showSnapshotDropdown).toBe(true);
});
