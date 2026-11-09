import { expect, it, mock } from 'bun:test';
import { onTopbarMouseDown } from '../src/app/actions/window';
import type { Window } from '@tauri-apps/api/window';

function context() {
  const startDragging = mock(async () => {});
  const winToggleMaximize = mock(async () => {});
  return {
    startDragging,
    app: {
      appWindow: { startDragging } as unknown as Window,
      winToggleMaximize,
    },
  };
}

function mouseDown(control: boolean, detail = 1, button = 0) {
  return {
    button,
    detail,
    target: { closest: () => (control ? {} : null) },
  } as unknown as MouseEvent;
}

it('starts one native drag for an empty titlebar press', async () => {
  const { app, startDragging } = context();
  await onTopbarMouseDown.call(app, mouseDown(false));
  expect(startDragging).toHaveBeenCalledTimes(1);
  expect(app.winToggleMaximize).not.toHaveBeenCalled();
});

it('never starts dragging or maximizes when pressing a titlebar control', async () => {
  const { app, startDragging } = context();
  await onTopbarMouseDown.call(app, mouseDown(true));
  await onTopbarMouseDown.call(app, mouseDown(true, 2));
  expect(startDragging).not.toHaveBeenCalled();
  expect(app.winToggleMaximize).not.toHaveBeenCalled();
});

it('double-clicks empty titlebar space through a single maximize handler', async () => {
  const { app, startDragging } = context();
  await onTopbarMouseDown.call(app, mouseDown(false, 2));
  expect(startDragging).not.toHaveBeenCalled();
  expect(app.winToggleMaximize).toHaveBeenCalledTimes(1);
});

it('ignores right and middle presses on empty titlebar space', async () => {
  const { app, startDragging } = context();
  await onTopbarMouseDown.call(app, mouseDown(false, 1, 1));
  await onTopbarMouseDown.call(app, mouseDown(false, 1, 2));
  expect(startDragging).not.toHaveBeenCalled();
  expect(app.winToggleMaximize).not.toHaveBeenCalled();
});
