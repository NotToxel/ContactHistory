<script lang="ts">
  import ArchiveSearchRule from './ArchiveSearchRule.svelte';
  import {
    newArchiveQuery,
    newSearchRule,
    type ArchiveSearchQuery,
  } from '../../lib/archive-search';
  import type { AppModel } from '../model.svelte';
  let { app }: { app: AppModel } = $props();
  let rule = $state(newSearchRule());
  let scope = $state<ArchiveSearchQuery['scope']>('snapshot');
  function open(run: boolean) {
    const query = newArchiveQuery(app.selected?.id ?? null);
    query.text = app.search;
    query.scope = scope;
    query.sequence = app.capture?.sequence ?? null;
    if (rule.value.trim() || ['present', 'missing'].includes(rule.operator))
      query.rules = [{ ...rule }];
    app.archiveSearch.query = query;
    app.archiveSearch.initialized = true;
    app.openArchiveSearch();
    if (run) void app.archiveSearch.run();
  }
</script>

<section class="search-filter-popover archive-controls" aria-label="Search filters">
  <div class="archive-popover-heading">
    <strong>Search filters</strong><button
      type="button"
      class="icon-btn"
      aria-label="Close search filters"
      onclick={() => (app.showSearchFilters = false)}
      ><span class="material-symbols-outlined">close</span></button
    >
  </div>
  <label
    >Search in<select bind:value={scope}
      ><option value="snapshot">Selected snapshot #{app.capture?.sequence}</option><option
        value="latest">Latest snapshot</option
      ><option value="history">All archived history</option></select
    ></label
  >
  <ArchiveSearchRule {rule} />
  <p>Your search-bar text is included. Add more rules and search for changes in Archive Search.</p>
  <div class="archive-popover-actions">
    <button type="button" class="btn-secondary" onclick={() => open(false)}
      >Advanced archive search…</button
    ><button type="button" class="btn-primary" onclick={() => open(true)}>Search</button>
  </div>
</section>
