import { api, type Contact, type ContactHistoryEntry } from '../../lib/ipc';
import type { AppModel } from '../model.svelte';
export async function selectContact(
  this: Pick<
    AppModel,
    | 'capture'
    | 'contactHistory'
    | 'detail'
    | 'detailViewEl'
    | 'expandedHistoryVersions'
    | 'isScrolled'
    | 'loadingHistory'
    | 'media'
    | 'mediaCache'
    | 'originalDetail'
    | 'previewBusy'
    | 'previewRequest'
    | 'previewSequence'
    | 'recordNavigation'
    | 'rememberContactsList'
    | 'selected'
    | 'selectedPhotoUrl'
    | 'showDetailMenu'
    | 'showStickyName'
  >,
  contact: Contact,
): Promise<void> {
  this.rememberContactsList();
  const request = ++this.previewRequest;
  this.originalDetail = contact;
  this.previewSequence = null;
  this.previewBusy = false;
  this.detail = contact;
  this.recordNavigation();
  this.showStickyName = false;
  this.isScrolled = false;
  this.showDetailMenu = false;
  if (this.detailViewEl) {
    this.detailViewEl.scrollTop = 0;
  }
  this.selectedPhotoUrl = null;
  this.contactHistory = [];
  this.expandedHistoryVersions = new Set();
  const accountId = this.selected?.id;
  const sequence = this.capture?.sequence;
  const mediaKey = JSON.stringify([accountId, sequence, contact.resource_name]);
  this.media = this.mediaCache.get(mediaKey) || [];
  const isCurrent = () =>
    request === this.previewRequest &&
    this.selected?.id === accountId &&
    this.capture?.sequence === sequence &&
    this.detail?.resource_name === contact.resource_name;
  if (accountId) {
    if (sequence !== undefined) {
      void api.media(accountId, sequence, contact.resource_name).then((loadedMedia) => {
        if (!isCurrent()) return;
        this.mediaCache.set(mediaKey, loadedMedia);
        this.media = loadedMedia;
      }).catch(() => {});
    }
    this.loadingHistory = true;
    try {
      const history = await api.contactHistory(accountId, contact.resource_name);
      if (isCurrent()) this.contactHistory = history;
    } catch (e) {
      if (request === this.previewRequest) this.contactHistory = [];
    } finally {
      if (request === this.previewRequest) this.loadingHistory = false;
    }
  }
}

export function selectLabelFilter(
  this: Pick<
    AppModel,
    | 'detail'
    | 'offset'
    | 'recordNavigation'
    | 'selectedGroups'
    | 'sidebarCollapsed'
    | 'updateDisplayedContacts'
  >,
  groupResourceName: string | null,
): void {
  if (groupResourceName === null) {
    this.selectedGroups = [];
  } else {
    this.selectedGroups = [groupResourceName];
  }
  if (window.innerWidth < 1000) this.sidebarCollapsed = true;
  this.offset = 0;
  this.detail = undefined;
  this.updateDisplayedContacts();
  this.recordNavigation();
}

export function toggleLabelFilter(
  this: Pick<
    AppModel,
    | 'detail'
    | 'offset'
    | 'recordNavigation'
    | 'selectedGroups'
    | 'sidebarCollapsed'
    | 'updateDisplayedContacts'
  >,
  groupResourceName: string,
): void {
  if (this.selectedGroups.includes(groupResourceName)) {
    this.selectedGroups = this.selectedGroups.filter((g) => g !== groupResourceName);
  } else {
    this.selectedGroups = [...this.selectedGroups, groupResourceName];
  }
  if (window.innerWidth < 1000) this.sidebarCollapsed = true;
  this.offset = 0;
  this.detail = undefined;
  this.updateDisplayedContacts();
  this.recordNavigation();
}

export function isolateLabelFilter(
  this: Pick<
    AppModel,
    | 'detail'
    | 'offset'
    | 'recordNavigation'
    | 'selectedGroups'
    | 'sidebarCollapsed'
    | 'updateDisplayedContacts'
  >,
  groupResourceName: string,
): void {
  this.selectedGroups = [groupResourceName];
  if (window.innerWidth < 1000) this.sidebarCollapsed = true;
  this.offset = 0;
  this.detail = undefined;
  this.updateDisplayedContacts();
  this.recordNavigation();
}

export function clearLabelFilter(
  this: Pick<
    AppModel,
    | 'detail'
    | 'offset'
    | 'recordNavigation'
    | 'selectedGroups'
    | 'sidebarCollapsed'
    | 'updateDisplayedContacts'
  >,
): void {
  this.selectedGroups = [];
  if (window.innerWidth < 1000) this.sidebarCollapsed = true;
  this.offset = 0;
  this.detail = undefined;
  this.updateDisplayedContacts();
  this.recordNavigation();
}

export async function changeCapture(
  this: Pick<
    AppModel,
    | 'capture'
    | 'captures'
    | 'detail'
    | 'loadingSnapshotContents'
    | 'snapshotChangeRequest'
    | 'offset'
    | 'recordNavigation'
    | 'refreshChanges'
    | 'refreshContacts'
    | 'refreshGroups'
    | 'selectedGroups'
    | 'showSnapshotDropdown'
  >,
  sequence: number,
): Promise<void> {
  const next = this.captures.find((c) => c.sequence === sequence);
  if (!next) return;
  const request = ++this.snapshotChangeRequest;
  this.loadingSnapshotContents = true;
  this.capture = next;
  this.detail = undefined;
  this.offset = 0;
  this.selectedGroups = [];
  this.showSnapshotDropdown = false;
  try {
    await this.refreshGroups();
    if (request !== this.snapshotChangeRequest) return;
    await this.refreshContacts();
  } finally {
    if (request === this.snapshotChangeRequest) this.loadingSnapshotContents = false;
  }
  if (request !== this.snapshotChangeRequest) return;
  await this.refreshChanges();
  if (request === this.snapshotChangeRequest) this.recordNavigation();
}

export async function previewContactRevision(
  this: Pick<
    AppModel,
    | 'detail'
    | 'detailViewEl'
    | 'media'
    | 'originalDetail'
    | 'pageView'
    | 'previewBusy'
    | 'previewRequest'
    | 'previewSequence'
    | 'selected'
    | 'selectedPhotoUrl'
    | 'toastMessage'
  >,
  entry: ContactHistoryEntry,
): Promise<void> {
  if (
    !this.selected ||
    !this.originalDetail ||
    !entry.after ||
    this.previewBusy ||
    this.detail?.version === entry.version
  )
    return;
  const request = ++this.previewRequest;
  const resourceName = this.originalDetail.resource_name;
  this.previewBusy = true;
  try {
    const contact = await api.contactAtSnapshot(this.selected.id, entry.sequence, resourceName);
    if (request !== this.previewRequest || !contact) return;
    const previewMedia = await api
      .media(this.selected.id, entry.sequence, resourceName)
      .catch(() => []);
    if (request !== this.previewRequest) return;
    if (this.detail?.resource_name !== resourceName || this.pageView !== 'contacts') return;
    this.detail = contact;
    this.media = previewMedia;
    this.previewSequence = entry.sequence;
    this.selectedPhotoUrl = null;
    this.detailViewEl?.scrollTo({ top: 0 });
  } catch (e) {
    if (request === this.previewRequest)
      this.toastMessage = `Could not preview revision: ${String(e)}`;
  } finally {
    if (request === this.previewRequest) this.previewBusy = false;
  }
}

export function restoreContactRevision(
  this: Pick<
    AppModel,
    | 'capture'
    | 'detail'
    | 'media'
    | 'mediaCache'
    | 'originalDetail'
    | 'previewBusy'
    | 'previewRequest'
    | 'previewSequence'
    | 'selected'
    | 'selectedPhotoUrl'
  >,
): void {
  if (!this.originalDetail) return;
  this.previewRequest++;
  this.detail = this.originalDetail;
  this.previewSequence = null;
  this.previewBusy = false;
  this.selectedPhotoUrl = null;
  const mediaKey = JSON.stringify([this.selected?.id, this.capture?.sequence, this.originalDetail.resource_name]);
  this.media = this.mediaCache.get(mediaKey) || [];
}

export function selectPreviousContact(
  this: Pick<AppModel, 'detailIndex' | 'hasPreviousContact' | 'selectContact' | 'sortedContacts'>,
): void {
  if (this.hasPreviousContact && this.detailIndex > 0) {
    this.selectContact(this.sortedContacts[this.detailIndex - 1]);
  }
}

export function selectNextContact(
  this: Pick<AppModel, 'detailIndex' | 'hasNextContact' | 'selectContact' | 'sortedContacts'>,
): void {
  if (
    this.hasNextContact &&
    this.detailIndex >= 0 &&
    this.detailIndex < this.sortedContacts.length - 1
  ) {
    this.selectContact(this.sortedContacts[this.detailIndex + 1]);
  }
}
