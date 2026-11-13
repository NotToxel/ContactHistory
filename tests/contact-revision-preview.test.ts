import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { api, type ContactHistoryEntry } from '../src/lib/ipc';
import { previewContactRevision } from '../src/app/actions/contacts';

afterEach(() => mock.restore());
function context(): ThisParameterType<typeof previewContactRevision> {
  const contact = { resource_name: 'people/1', display_name: 'Alex', version: 2, payload: {} };
  return {
    selected: { id: 'a', subject: 'a', email: 'a@example.test' },
    originalDetail: contact,
    detail: contact,
    previewBusy: false,
    previewSequence: null,
    previewRequest: 0,
    pageView: 'contacts',
    detailViewEl: undefined,
    media: [],
    selectedPhotoUrl: null,
    toastMessage: '',
  };
}
const entry: ContactHistoryEntry = {
  sequence: 1,
  version: 2,
  committed_at: '2026-11-01',
  before: null,
  after: {},
};

it('does not fetch the displayed revision even when it was first captured in an earlier snapshot', async () => {
  const query = spyOn(api, 'contactAtSnapshot');
  const ctx = context();
  await previewContactRevision.call(ctx, entry);
  expect(query).not.toHaveBeenCalled();
  expect(ctx.previewBusy).toBe(false);
  expect(ctx.previewSequence).toBeNull();
});

it('still previews a different revision and treats it as displayed on subsequent requests', async () => {
  const ctx = context();
  const older = { ...entry, version: 1 };
  const query = spyOn(api, 'contactAtSnapshot').mockResolvedValue({ ...ctx.detail!, version: 1 });
  spyOn(api, 'media').mockResolvedValue([]);
  await previewContactRevision.call(ctx, older);
  expect(query).toHaveBeenCalledTimes(1);
  expect(ctx.detail?.version).toBe(1);
  expect(ctx.previewSequence).toBe(1);
  await previewContactRevision.call(ctx, older);
  expect(query).toHaveBeenCalledTimes(1);
});
