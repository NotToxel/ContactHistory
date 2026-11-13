import { afterEach, expect, it, mock } from 'bun:test';
import { handleGlobalKeyDown } from '../src/app/actions/keyboard';

const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.document = originalDocument;
});
function context() {
  const app: ThisParameterType<typeof handleGlobalKeyDown> = {
    showSettingsModal: false,
    detail: {} as any,
    hasData: true,
    pageView: 'contacts',
    search: 'Alex',
    searchDropdownOpen: false,
    searchInputEl: { focus: mock(() => {}), select: mock(() => {}) } as any,
    selectedContactKeys: ['people/1'],
    showAccountMenu: false,
    showSnapshotDropdown: false,
    showSelectionMenu: false,
    showDownloadMenu: false,
    clearContactSelection: mock(() => {}),
    clearSearch: mock(() => {}),
    goBack: mock(() => {}),
    goForward: mock(() => {}),
    openPrintDialog: mock(() => {}),
    recordNavigation: mock(() => {}),
    refreshContactSelectionPreview: mock(() => {}),
    selectAllVisible: mock(() => {}),
    selectNextContact: mock(() => {}),
    selectPreviousContact: mock(() => {}),
  };
  return app;
}
function key(key: string, modifiers: Record<string, boolean> = {}) {
  return {
    key,
    preventDefault: mock(() => {}),
    defaultPrevented: false,
    ...modifiers,
  } as unknown as KeyboardEvent;
}
function documentWithDialog(open: boolean) {
  globalThis.document = {
    querySelector: mock(() => (open ? {} : null)),
    activeElement: { tagName: 'BUTTON' },
  } as unknown as Document;
}

it('keeps navigation, search, selection and print shortcuts out of contacts while Settings is open', () => {
  documentWithDialog(false);
  const ctx = context();
  ctx.showSettingsModal = true;
  const detail = ctx.detail;
  for (const event of [
    key('ArrowLeft'),
    key('ArrowRight'),
    key('j'),
    key('k'),
    key('Backspace'),
    key('Escape'),
    key('ArrowLeft', { altKey: true }),
    key('ArrowRight', { altKey: true }),
    key('a', { ctrlKey: true }),
    key('f', { ctrlKey: true }),
    key('p', { ctrlKey: true }),
  ])
    handleGlobalKeyDown.call(ctx, event);
  expect(ctx.detail).toBe(detail);
  for (const fn of [
    ctx.goBack,
    ctx.goForward,
    ctx.selectPreviousContact,
    ctx.selectNextContact,
    ctx.selectAllVisible,
    ctx.clearContactSelection,
    ctx.clearSearch,
    ctx.openPrintDialog,
    ctx.searchInputEl!.focus,
  ]) {
    expect(fn).not.toHaveBeenCalled();
  }
});

it('also respects other open dialogs and events already handled by a dropdown', () => {
  documentWithDialog(true);
  const ctx = context();
  handleGlobalKeyDown.call(ctx, key('ArrowRight'));
  documentWithDialog(false);
  handleGlobalKeyDown.call(ctx, key('ArrowRight', { defaultPrevented: true }));
  expect(ctx.selectNextContact).not.toHaveBeenCalled();
});

it('retains contact navigation and search shortcuts after the dialog closes', () => {
  documentWithDialog(false);
  const ctx = context();
  handleGlobalKeyDown.call(ctx, key('ArrowRight'));
  handleGlobalKeyDown.call(ctx, key('ArrowLeft'));
  handleGlobalKeyDown.call(ctx, key('f', { ctrlKey: true }));
  expect(ctx.selectNextContact).toHaveBeenCalledTimes(1);
  expect(ctx.selectPreviousContact).toHaveBeenCalledTimes(1);
  expect(ctx.searchInputEl!.focus).toHaveBeenCalledTimes(1);
});
