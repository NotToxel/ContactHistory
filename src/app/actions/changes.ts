import { api } from '../../lib/ipc';
import type { AppModel } from '../model.svelte';
export async function refreshChanges(
  this: Pick<
    AppModel,
    | 'capture'
    | 'captures'
    | 'changes'
    | 'chosenChange'
    | 'loadingComparison'
    | 'compareBaseSeq'
    | 'compareTargetSeq'
    | 'selected'
  >,
): Promise<void> {
  if (!this.selected || !this.capture) {
    this.changes = [];
    return;
  }
  this.loadingComparison = true;
  this.compareTargetSeq = this.capture.sequence;
  const prior = this.captures.find((c) => c.sequence < this.capture!.sequence);
  this.compareBaseSeq = prior ? prior.sequence : this.capture.sequence;
  try {
    if (this.compareBaseSeq === this.compareTargetSeq) {
      this.changes = await api.changes(this.selected.id, this.capture.sequence, 0);
    } else {
      this.changes = await api.compareSnapshots(
        this.selected.id,
        this.compareBaseSeq,
        this.compareTargetSeq,
      );
    }
  } catch {
    this.changes = [];
  } finally {
    this.loadingComparison = false;
  }
  this.chosenChange = undefined;
}

export async function refreshChangesComparison(
  this: Pick<
    AppModel,
    | 'busy'
    | 'changes'
    | 'chosenChange'
    | 'loadingComparison'
    | 'compareBaseSeq'
    | 'compareTargetSeq'
    | 'error'
    | 'selected'
  >,
): Promise<void> {
  if (!this.selected || this.compareBaseSeq === null || this.compareTargetSeq === null) {
    this.changes = [];
    return;
  }
  this.busy = true;
  this.loadingComparison = true;
  try {
    if (this.compareBaseSeq === this.compareTargetSeq) {
      this.changes = await api.changes(this.selected.id, this.compareTargetSeq, 0);
    } else {
      this.changes = await api.compareSnapshots(
        this.selected.id,
        this.compareBaseSeq,
        this.compareTargetSeq,
      );
    }
  } catch (e) {
    this.changes = [];
    this.error = String(e);
  } finally {
    this.busy = false;
    this.loadingComparison = false;
  }
  this.chosenChange = undefined;
}

export async function refreshAllChanges(
  this: Pick<
    AppModel,
    | 'changelogList'
    | 'loadingChangelog'
    | 'hasMoreChangelog'
    | 'changelogRequest'
    | 'selected'
    | 'error'
  >,
  append = false,
): Promise<void> {
  if (append && this.loadingChangelog) return;
  const request = ++this.changelogRequest;
  if (!this.selected) {
    this.changelogList = [];
    this.hasMoreChangelog = false;
    this.loadingChangelog = false;
    return;
  }
  this.loadingChangelog = true;
  const accountId = this.selected.id;
  if (!append) {
    this.changelogList = [];
    this.hasMoreChangelog = false;
  }
  try {
    const entries = await api.allChanges(accountId, 2000, append ? this.changelogList.length : 0);
    if (request !== this.changelogRequest || accountId !== this.selected?.id) return;
    this.changelogList = append ? [...this.changelogList, ...entries] : entries;
    this.hasMoreChangelog = entries.length === 2000;
  } catch (e) {
    if (request !== this.changelogRequest || accountId !== this.selected?.id) return;
    this.error = `Unable to load changelog: ${String(e)}`;
  } finally {
    if (request === this.changelogRequest) this.loadingChangelog = false;
  }
}

export function swapComparisonSnapshots(
  this: Pick<
    AppModel,
    'compareBaseSeq' | 'compareTargetSeq' | 'recordNavigation' | 'refreshChangesComparison'
  >,
): void {
  const temp = this.compareBaseSeq;
  this.compareBaseSeq = this.compareTargetSeq;
  this.compareTargetSeq = temp;
  this.refreshChangesComparison();
  this.recordNavigation();
}

export function compareSnapshotWithPrior(
  this: Pick<
    AppModel,
    | 'captures'
    | 'changesTab'
    | 'compareBaseSeq'
    | 'compareTargetSeq'
    | 'recordNavigation'
    | 'refreshChangesComparison'
  >,
  seq: number,
): void {
  this.compareTargetSeq = seq;
  const prior = this.captures.find((c) => c.sequence < seq);
  this.compareBaseSeq = prior ? prior.sequence : seq;
  this.changesTab = 'comparison';
  this.refreshChangesComparison();
  this.recordNavigation();
}

export function toggleSnapshotCollapse(
  this: Pick<AppModel, 'collapsedSnapshots'>,
  seq: number,
): void {
  const next = new Set(this.collapsedSnapshots);
  if (next.has(seq)) {
    next.delete(seq);
  } else {
    next.add(seq);
  }
  this.collapsedSnapshots = next;
}
