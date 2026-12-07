import { save, open } from '@tauri-apps/plugin-dialog';
import { api, type Account } from '../../lib/ipc';
import type { AppModel } from '../model.svelte';

export async function refreshAccountHealth(
  this: Pick<
    AppModel,
    'selected' | 'accountHealth' | 'accountHealthError' | 'accountHealthRequest' | 'connected'
  >,
): Promise<void> {
  const request = ++this.accountHealthRequest;
  const accountId = this.selected?.id;
  if (!accountId) {
    this.accountHealth = null;
    this.accountHealthError = '';
    this.connected = false;
    return;
  }
  try {
    const health = await api.health(accountId);
    if (request !== this.accountHealthRequest || accountId !== this.selected?.id) return;
    this.accountHealth = health;
    this.connected = health.connected;
    this.accountHealthError = '';
  } catch {
    if (request !== this.accountHealthRequest || accountId !== this.selected?.id) return;
    this.accountHealthError = 'Unable to refresh capture status. Try again.';
  }
}

export async function refreshAccounts(
  this: Pick<
    AppModel,
    | 'accounts'
    | 'capture'
    | 'captures'
    | 'changes'
    | 'contacts'
    | 'error'
    | 'groups'
    | 'pageView'
    | 'selectAccount'
    | 'selected'
    | 'refreshAccountHealth'
  >,
): Promise<void> {
  try {
    this.accounts = await api.accounts();
    if (this.accounts.length) {
      if (!this.selected || !this.accounts.some((a) => a.id === this.selected?.id)) {
        await this.selectAccount(this.accounts[0]);
      }
    } else {
      this.selected = undefined;
      this.captures = [];
      this.capture = undefined;
      this.contacts = [];
      this.changes = [];
      this.groups = [];
      this.pageView = 'onboarding';
      await this.refreshAccountHealth();
    }
  } catch (e) {
    this.error = String(e);
  }
}

export async function selectAccount(
  this: Pick<
    AppModel,
    | 'accountProfile'
    | 'accountLoadRequest'
    | 'capture'
    | 'captures'
    | 'chosenChange'
    | 'changelogList'
    | 'changelogRequest'
    | 'hasMoreChangelog'
    | 'loadingChangelog'
    | 'loadingSnapshots'
    | 'loadingSnapshotContents'
    | 'snapshotChangeRequest'
    | 'connected'
    | 'accountHealth'
    | 'accountHealthError'
    | 'refreshAccountHealth'
    | 'detail'
    | 'due'
    | 'error'
    | 'missingFields'
    | 'navigate'
    | 'offset'
    | 'refreshAllChanges'
    | 'refreshChanges'
    | 'refreshContacts'
    | 'refreshGroups'
    | 'search'
    | 'selected'
    | 'selectedGroups'
  >,
  account: Account,
): Promise<void> {
  const request = ++this.accountLoadRequest;
  const isCurrent = () => request === this.accountLoadRequest && this.selected?.id === account.id;
  this.snapshotChangeRequest++;
  this.loadingSnapshots = true;
  this.loadingSnapshotContents = true;
  this.missingFields = [];
  this.error = '';
  this.selected = account;
  this.accountProfile = null;
  this.accountHealth = null;
  this.accountHealthError = '';
  this.connected = false;
  this.changelogRequest++;
  this.changelogList = [];
  this.hasMoreChangelog = false;
  this.loadingChangelog = false;
  this.detail = undefined;
  this.chosenChange = undefined;
  this.search = '';
  this.offset = 0;
  this.selectedGroups = [];
  try {
    const profile = api.profile(account.id).catch(() => null);
    const captures = await api.captures(account.id);
    if (!isCurrent()) return;
    this.captures = captures;
    this.capture = this.captures[0];
    this.loadingSnapshots = false;
    void profile.then((value) => {
      if (isCurrent()) this.accountProfile = value;
    });
    await this.refreshGroups();
    if (!isCurrent()) return;
    await this.refreshContacts();
    if (!isCurrent()) return;
    this.loadingSnapshotContents = false;
    const due = await api.due(account.id);
    if (!isCurrent()) return;
    this.due = due;
    await this.refreshAccountHealth();
    if (!isCurrent()) return;
    await this.refreshChanges();
    if (!isCurrent()) return;
    if (this.captures.length > 0) {
      this.navigate('contacts');
    } else {
      this.navigate('onboarding');
    }
  } catch (e) {
    if (isCurrent()) this.error = String(e);
  } finally {
    if (request === this.accountLoadRequest) {
      this.loadingSnapshots = false;
      this.loadingSnapshotContents = false;
    }
  }
}

export async function refreshGroups(
  this: Pick<AppModel, 'capture' | 'groups' | 'groupsRequest' | 'loadingGroups' | 'selected'>,
): Promise<void> {
  const request = ++this.groupsRequest;
  const accountId = this.selected?.id;
  const sequence = this.capture?.sequence;
  if (!accountId || sequence === undefined) {
    this.groups = [];
    this.loadingGroups = false;
    return;
  }
  this.loadingGroups = true;
  const isCurrent = () =>
    request === this.groupsRequest &&
    this.selected?.id === accountId &&
    this.capture?.sequence === sequence;
  try {
    const fetched = await api.groups(accountId, sequence);
    if (isCurrent()) this.groups = fetched;
  } catch {
    if (isCurrent()) this.groups = [];
  } finally {
    if (request === this.groupsRequest) this.loadingGroups = false;
  }
}

export async function refreshContacts(
  this: Pick<
    AppModel,
    | 'allSnapshotContacts'
    | 'avatarMap'
    | 'capture'
    | 'contacts'
    | 'contactsRequest'
    | 'loadingContacts'
    | 'detail'
    | 'error'
    | 'media'
    | 'selected'
    | 'updateDisplayedContacts'
  >,
): Promise<void> {
  const request = ++this.contactsRequest;
  const accountId = this.selected?.id;
  const sequence = this.capture?.sequence;
  if (!accountId || sequence === undefined) {
    this.allSnapshotContacts = [];
    this.avatarMap = {};
    this.contacts = [];
    this.loadingContacts = false;
    return;
  }
  this.loadingContacts = true;
  const isCurrent = () =>
    request === this.contactsRequest &&
    this.selected?.id === accountId &&
    this.capture?.sequence === sequence;
  try {
    const [nextContacts, nextAvatars] = await Promise.all([
      api.contacts(accountId, sequence, '', null, 0),
      api
        .avatars(accountId, sequence)
        .catch(() => ({}) as Record<string, string>),
    ]);
    if (!isCurrent()) return;
    this.allSnapshotContacts = nextContacts;
    this.avatarMap = nextAvatars;
    this.updateDisplayedContacts();
  } catch (e) {
    if (!isCurrent()) return;
    this.error = String(e);
    this.allSnapshotContacts = [];
    this.contacts = [];
  } finally {
    if (request === this.contactsRequest) this.loadingContacts = false;
  }
  if (isCurrent()) {
    this.detail = undefined;
    this.media = [];
  }
}

export async function backupSelected(
  this: Pick<
    AppModel,
    | 'captures'
    | 'error'
    | 'selected'
    | 'backupBusy'
    | 'backupProgress'
    | 'backupResult'
    | 'archiveActionBusy'
  >,
): Promise<void> {
  if (this.backupBusy || this.archiveActionBusy || !this.selected || this.captures.length === 0)
    return;
  const account = this.selected;
  this.backupBusy = true;
  try {
    const destination = await save({
      title: 'Back up archive',
      defaultPath: `contact-history-${account.email}-${new Date().toISOString().replace(/[:.]/g, '-')}.contacthistory`,
    });
    if (destination) {
      this.error = '';
      this.backupResult = null;
      this.backupProgress = `Preparing backup for ${account.email}…`;
      await api.backupAccount(account.id, destination, (message) => {
        this.backupProgress = message;
      });
      this.backupResult = { path: destination, email: account.email };
    }
  } catch (e) {
    this.error = `Backup failed for ${account.email}: ${String(e)}`;
  } finally {
    this.backupBusy = false;
    this.backupProgress = '';
  }
}

export async function openBackupFolder(
  this: Pick<AppModel, 'backupResult' | 'error'>,
): Promise<void> {
  if (!this.backupResult) return;
  try {
    await api.openBackupDir(this.backupResult.path);
  } catch (e) {
    this.error = `Unable to open backup folder: ${String(e)}`;
  }
}

export async function restoreLocal(
  this: Pick<AppModel, 'error' | 'refreshAccounts' | 'selectAccount'>,
): Promise<void> {
  try {
    const source = await open({ directory: true, multiple: false });
    if (typeof source === 'string') {
      const account = await api.restoreArchive(source);
      await this.refreshAccounts();
      await this.selectAccount(account);
    }
  } catch (e) {
    this.error = String(e);
  }
}

export async function disconnectSelected(
  this: Pick<
    AppModel,
    | 'capture'
    | 'captures'
    | 'changes'
    | 'contacts'
    | 'error'
    | 'groups'
    | 'refreshAccounts'
    | 'selected'
    | 'settingsError'
  >,
): Promise<void> {
  if (!this.selected) return;
  this.settingsError = '';
  try {
    await api.disconnect(this.selected.id);
    this.selected = undefined;
    this.captures = [];
    this.capture = undefined;
    this.contacts = [];
    this.changes = [];
    this.groups = [];
    await this.refreshAccounts();
  } catch (e) {
    this.error = String(e);
    this.settingsError = String(e);
  }
}

export async function connectNewAccount(
  this: Pick<
    AppModel,
    'busy' | 'clientId' | 'clientSecret' | 'error' | 'refreshAccounts' | 'selectAccount'
  >,
): Promise<void> {
  this.busy = true;
  this.error = '';
  try {
    const account = await api.connect(this.clientId.trim(), this.clientSecret.trim());
    await this.refreshAccounts();
    await this.selectAccount(account);
    this.clientSecret = '';
  } catch (e) {
    this.error = String(e);
  } finally {
    this.busy = false;
  }
}

export async function reconnectSelected(
  this: Pick<
    AppModel,
    | 'busy'
    | 'captureProgress'
    | 'error'
    | 'selected'
    | 'refreshAccounts'
    | 'selectAccount'
    | 'captureNow'
  >,
): Promise<void> {
  if (!this.selected || this.busy) return;
  const account = this.selected;
  this.busy = true;
  this.error = '';
  this.captureProgress = {
    account_id: account.id,
    stage: 'contacts',
    message: `Complete Google sign-in for ${account.email} in your browser...`,
  };
  try {
    const reconnected = await api.reconnect(account.id);
    await this.refreshAccounts();
    await this.selectAccount(reconnected);
  } catch (e) {
    this.error = `GOOGLE_REAUTH_REQUIRED: Unable to reconnect Google. ${String(e)}`;
    return;
  } finally {
    this.busy = false;
    this.captureProgress = null;
  }
  await this.captureNow();
}
