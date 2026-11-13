import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import * as dialog from '@tauri-apps/plugin-dialog';
import { api, type Capture } from '../src/lib/ipc';
import { backupSelected, openBackupFolder } from '../src/app/actions/accounts';

afterEach(() => mock.restore());
function context() {
  return {
    selected: { id: 'first', subject: 'first', email: 'first@example.test' },
    captures: [{} as Capture],
    error: '',
    backupBusy: false,
    archiveActionBusy: false,
    backupProgress: '',
    backupResult: null as { path: string; email: string } | null,
  };
}

it('keeps the chosen account stable, reports progress, and blocks duplicate backups', async () => {
  let choose!: (path: string | null) => void;
  const save = spyOn(dialog, 'save').mockImplementation(
    () =>
      new Promise((resolve) => {
        choose = resolve;
      }),
  );
  let finish!: () => void;
  const backup = spyOn(api, 'backupAccount').mockImplementation(async (_id, _path, progress) => {
    progress?.('Copying photos: 3 of 8');
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const ctx = context();
  const pending = backupSelected.call(ctx);
  expect(ctx.backupBusy).toBe(true);
  ctx.selected = { id: 'other', subject: 'other', email: 'other@example.test' };
  await backupSelected.call(ctx);
  expect(save).toHaveBeenCalledTimes(1);
  choose('C:/Backups/test.contacthistory');
  await Promise.resolve();
  expect(backup.mock.calls[0].slice(0, 2)).toEqual(['first', 'C:/Backups/test.contacthistory']);
  expect(ctx.backupProgress).toBe('Copying photos: 3 of 8');
  expect(ctx.backupResult).toBeNull();
  finish();
  await pending;
  expect(ctx.backupBusy).toBe(false);
  expect(ctx.backupProgress).toBe('');
  expect(ctx.backupResult).toEqual({
    path: 'C:/Backups/test.contacthistory',
    email: 'first@example.test',
  });
});

it('treats cancelling the location picker as a cancellation and preserves previous success', async () => {
  spyOn(dialog, 'save').mockResolvedValue(null);
  const backup = spyOn(api, 'backupAccount');
  const ctx = context();
  ctx.backupResult = { path: 'previous', email: ctx.selected.email };
  await backupSelected.call(ctx);
  expect(backup).not.toHaveBeenCalled();
  expect(ctx.backupBusy).toBe(false);
  expect(ctx.backupResult?.path).toBe('previous');
  expect(ctx.error).toBe('');
});

it('clears busy state and never claims success when writing fails', async () => {
  spyOn(dialog, 'save').mockResolvedValue('C:/Backups/test.contacthistory');
  spyOn(api, 'backupAccount').mockRejectedValue(new Error('Disk full'));
  const ctx = context();
  await backupSelected.call(ctx);
  expect(ctx.backupBusy).toBe(false);
  expect(ctx.backupProgress).toBe('');
  expect(ctx.backupResult).toBeNull();
  expect(ctx.error).toContain('Disk full');
});

it('opens the completed backup and keeps its confirmation when the folder cannot open', async () => {
  const open = spyOn(api, 'openBackupDir').mockRejectedValue(new Error('Folder moved'));
  const ctx = context();
  ctx.backupResult = { path: 'C:/Backups/completed.contacthistory', email: ctx.selected.email };
  await openBackupFolder.call(ctx);
  expect(open).toHaveBeenCalledWith('C:/Backups/completed.contacthistory');
  expect(ctx.error).toContain('Folder moved');
  expect(ctx.backupResult).not.toBeNull();
});
