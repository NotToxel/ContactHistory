import { api } from '../lib/ipc';
import {
  newArchiveQuery,
  validateArchiveQuery,
  type ArchiveSearchQuery,
  type ArchiveSearchHit,
} from '../lib/archive-search';
export class ArchiveSearchModel {
  query = $state<ArchiveSearchQuery>(newArchiveQuery());
  submitted = $state.raw<ArchiveSearchQuery | null>(null);
  hits = $state.raw<ArchiveSearchHit[]>([]);
  selected = $state.raw<ArchiveSearchHit | null>(null);
  busy = $state(false);
  error = $state('');
  status = $state('');
  hasMore = $state(false);
  page = $state(0);
  searched = $state(false);
  initialized = false;
  resultRevision = $state(0);
  filtersOpen = $state(true);
  private requestId = '';
  changed = $derived(
    this.submitted !== null && JSON.stringify(this.query) !== JSON.stringify(this.submitted),
  );
  initialize(accountId: string | null) {
    if (!this.initialized) {
      this.query = newArchiveQuery(accountId);
      this.initialized = true;
    }
  }
  async run(page = 0, useSubmitted = false, append = false) {
    const query = structuredClone(
      $state.snapshot(useSubmitted ? (this.submitted ?? this.query) : this.query),
    );
    const error = validateArchiveQuery(query);
    if (error) {
      this.error = error;
      return;
    }
    this.cancel();
    const id = crypto.randomUUID();
    this.requestId = id;
    this.busy = true;
    this.error = '';
    this.status = 'Searching the local archive…';
    try {
      const result = await api.searchArchive(id, query, page * 50);
      if (this.requestId !== id) return;
      this.hits = append ? [...this.hits, ...result.hits] : result.hits;
      this.hasMore = result.has_more;
      this.page = page;
      this.submitted = query;
      this.searched = true;
      if (!append) {
        this.selected = null;
        this.resultRevision++;
        this.filtersOpen = false;
      }
      this.status = this.hits.length
        ? `${this.hits.length} result${this.hits.length === 1 ? '' : 's'}${this.hasMore ? ' loaded' : ''}`
        : 'No matches found';
    } catch (error) {
      if (this.requestId === id) {
        this.error = String(error);
        this.status = 'Search failed. You can adjust the search and try again.';
      }
    } finally {
      if (this.requestId === id) {
        this.busy = false;
        this.requestId = '';
      }
    }
  }
  loadMore() {
    if (this.busy || !this.hasMore) return;
    return this.run(this.page + 1, true, true);
  }
  cancel() {
    const id = this.requestId;
    if (!id) return;
    this.requestId = '';
    this.busy = false;
    this.status = 'Search cancelled. Previous results are unchanged.';
    void api.cancelArchiveSearch(id).catch(() => {});
  }
  reset(accountId: string | null) {
    this.cancel();
    this.query = newArchiveQuery(accountId);
    this.hits = [];
    this.selected = null;
    this.submitted = null;
    this.searched = false;
    this.error = '';
    this.status = '';
    this.hasMore = false;
    this.page = 0;
    this.initialized = true;
    this.filtersOpen = true;
  }
}
