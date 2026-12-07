<script lang="ts">
  import LoadingSkeleton from '../../lib/LoadingSkeleton.svelte';
  import { tick } from 'svelte';
  import CustomSelect from '../../lib/CustomSelect.svelte';
  import {
    newArchiveQuery,
    newSearchRule,
    searchFields,
    searchFieldName,
    searchOperators,
    type SearchRule,
    type ArchiveSearchHit,
  } from '../../lib/archive-search';
  import { api, type Capture } from '../../lib/ipc';
  import ArchiveSearchRule from './ArchiveSearchRule.svelte';
  import FieldChanges from '../../lib/FieldChanges.svelte';
  import ContactPayloadViewer from '../../lib/ContactPayloadViewer.svelte';
  import SearchMatch from '../../lib/SearchMatch.svelte';
  import { formatBirthdayDate } from '../../lib/preferences';
  import type { AppModel } from '../model.svelte';
  let { app }: { app: AppModel } = $props();
  const search = $derived(app.archiveSearch);
  let snapshots = $state<Capture[]>([]);
  let snapshotsError = $state('');
  let snapshotsLoading = $state(false);
  let resultsHeading = $state<HTMLElement>();
  let previewElement = $state<HTMLElement>();
  let dataOpen = $state(false);
  let dataSide = $state<'before' | 'after'>('after');
  let returnToResult: HTMLButtonElement | null = null;
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }
  function selectResult(hit: ArchiveSearchHit, event: MouseEvent) {
    returnToResult = event.currentTarget as HTMLButtonElement;
    search.selected = hit;
  }
  async function closePreview() {
    search.selected = null;
    await tick();
    returnToResult?.focus({ preventScroll: true });
    returnToResult?.scrollIntoView({ block: 'nearest' });
  }
  $effect(() => {
    const revision = search.resultRevision;
    const element = resultsHeading;
    if (revision && element)
      void tick().then(() => element.closest('.archive-search-page')?.scrollTo({ top: 0 }));
  });
  $effect(() => {
    const selected = search.selected;
    const element = previewElement;
    if (selected && element)
      void tick().then(() => {
        const page = element.closest('.archive-search-page');
        if (page && page.clientWidth < 830) element.scrollIntoView({ block: 'start' });
      });
  });
  $effect(() => {
    const id = search.query.account_id;
    const selected = app.selected?.id;
    const captures = app.captures;
    let disposed = false;
    snapshotsError = '';
    snapshotsLoading = false;
    if (!id) {
      snapshots = [];
      return;
    }
    if (id === selected) {
      snapshots = captures;
      snapshotsLoading = app.loadingSnapshots;
      return;
    }
    snapshots = [];
    snapshotsLoading = true;
    void api
      .captures(id)
      .then((value) => {
        if (!disposed) snapshots = value;
      })
      .catch(() => {
        if (!disposed) snapshotsError = 'Unable to load snapshots for this account.';
      })
      .finally(() => {
        if (!disposed) snapshotsLoading = false;
      });
    return () => {
      disposed = true;
    };
  });
  function example(kind: 'email' | 'missing' | 'labels') {
    search.reset(app.selected?.id ?? null);
    if (kind === 'email') {
      search.query.scope = 'history';
      search.query.rules = [newSearchRule()];
    }
    if (kind === 'missing') {
      search.query.rules = [{ ...newSearchRule(), field: 'phone', operator: 'missing' }];
    }
    if (kind === 'labels') {
      search.query.mode = 'changes';
      search.query.scope = 'history';
      search.query.changed_field = 'label';
    }
  }
  const date = (value: string) => app.formatCaptureTime(value);
  const reason = (value: string) =>
    value
      .replace(
        /^(changed|added|removed) · (\w+)$/,
        (_, kind, field) => `${field === 'any' ? 'Contact' : searchFieldName(field)} ${kind}`,
      )
      .replace(
        /^(Matched|Before) (\w+) ·/,
        (_, side, field) => `${side === 'Before' ? 'Before: ' : ''}${searchFieldName(field)} ·`,
      );
  const describeRule = (r: SearchRule) =>
    `${searchFieldName(r.field)}${r.custom_key ? ` “${r.custom_key}”` : ''} ${searchOperators.find((op) => op[0] === r.operator)?.[1] ?? r.operator}${['present', 'missing'].includes(r.operator) ? '' : ` “${r.value}”`}${search.submitted?.mode === 'changes' ? ` (${r.side === 'either' ? 'before or after' : r.side})` : ''}`;
  const status = (hit: ArchiveSearchHit) =>
    hit.deleted
      ? 'Deleted from latest snapshot'
      : hit.current
        ? 'Latest snapshot'
        : 'Historical match';
  const submittedAccount = $derived(
    search.submitted?.account_id
      ? (app.accounts.find((a) => a.id === search.submitted?.account_id)?.email ??
          'Selected account')
      : 'All local accounts',
  );
  const terms = $derived([
    ...(search.submitted?.text.split(/\s+/) ?? []),
    ...(search.submitted?.rules
      .filter((r) => !['missing', 'present', 'not_contains', 'not_equals'].includes(r.operator))
      .map((r) => r.value) ?? []),
  ]);
  const scopeName = $derived(
    search.submitted?.scope === 'history'
      ? 'All archived history'
      : search.submitted?.scope === 'snapshot'
        ? `Snapshot #${search.submitted.sequence}`
        : 'Latest snapshot',
  );
  function previewFields(hit: ArchiveSearchHit) {
    const p = hit.after ?? hit.before ?? {};
    const contactRows = (key: string) =>
      ((p[key] as Record<string, unknown>[]) ?? [])
        .map(
          (row) =>
            `${row.value ?? row.canonicalForm ?? ''}${row.formattedType || row.type ? ` · ${row.formattedType ?? row.type}` : ''}`,
        )
        .filter(Boolean);
    const fields: Record<string, string[]> = {
      ...hit.fields,
      email: contactRows('emailAddresses'),
      phone: contactRows('phoneNumbers'),
      birthday: ((p.birthdays as any[]) ?? []).map((b) =>
        formatBirthdayDate(b.date, b.text, app.preferences.birthdayFormat),
      ),
    };
    return [
      'nickname',
      'email',
      'phone',
      'organization',
      'title',
      'label',
      'birthday',
      'address',
      'website',
      'notes',
      'custom',
      'favourite',
      'photo',
    ]
      .filter((key) => fields[key]?.length)
      .map((key) => [key, fields[key]] as [string, string[]]);
  }
</script>

<div class="archive-search-page archive-controls">
  <header class="archive-search-header">
    <div class="archive-title-block">
      <span class="material-symbols-outlined archive-title-icon" aria-hidden="true"
        >manage_search</span
      >
      <div>
        <h1>Archive search</h1>
        <p>Find a contact. Follow a change. Recover a detail.</p>
      </div>
    </div>
    <span class="archive-local"
      ><span class="material-symbols-outlined" aria-hidden="true">computer</span>On this computer</span
    >
  </header>
  <form
    class="archive-search-form"
    onsubmit={(event) => {
      event.preventDefault();
      void search.run();
    }}
  >
    <div class="archive-form-toolbar">
      <div class="archive-mode" role="group" aria-label="Search type">
        <button
          type="button"
          disabled={search.busy}
          aria-pressed={search.query.mode === 'contacts'}
          onclick={() => {
            search.query.mode = 'contacts';
            search.filtersOpen = true;
          }}><span class="material-symbols-outlined">person_search</span>Find contacts</button
        >
        <button
          type="button"
          disabled={search.busy}
          aria-pressed={search.query.mode === 'changes'}
          onclick={() => {
            search.query.mode = 'changes';
            search.filtersOpen = true;
          }}><span class="material-symbols-outlined">history</span>Find changes</button
        >
      </div>
      {#if search.searched}<button
          class="archive-filter-toggle"
          type="button"
          aria-expanded={search.filtersOpen}
          aria-controls="archive-search-conditions"
          onclick={() => (search.filtersOpen = !search.filtersOpen)}
          ><span class="material-symbols-outlined">tune</span>{search.filtersOpen
            ? 'Hide filters'
            : 'Edit filters'}</button
        >{/if}
    </div>
    <fieldset id="archive-search-conditions" disabled={search.busy} hidden={!search.filtersOpen}>
      <legend class="sr-only">Search conditions</legend>
      <label class="archive-keywords"
        >Keywords
        <div class="archive-keyword-input">
          <span class="material-symbols-outlined" aria-hidden="true">search</span><input
            aria-label="Archive search keywords"
            type="search"
            bind:value={search.query.text}
            placeholder="Search names, emails, phone numbers, notes…"
            maxlength="1000"
          />
        </div></label
      >
      <p class="archive-search-help">
        All words match within the same contact. Use field rules for more precise searches.
      </p>
      <div class="archive-scope-grid">
        <label>
          Account
          <CustomSelect
            compact
            disabled={search.busy}
            ariaLabel="Search account"
            bind:value={search.query.account_id}
            options={[
              { value: null, label: 'All local accounts' },
              ...app.accounts.map((account) => ({ value: account.id, label: account.email })),
            ]}
            onchange={(accountId) => {
              search.query.sequence = null;
              if (!accountId && search.query.scope === 'snapshot') search.query.scope = 'history';
            }}
          />
        </label>
        <label>
          Search in
          <CustomSelect
            compact
            disabled={search.busy}
            ariaLabel="Archive search scope"
            bind:value={search.query.scope}
            options={[
              { value: 'latest', label: 'Latest snapshot' },
              { value: 'snapshot', label: 'Selected snapshot', disabled: !search.query.account_id },
              { value: 'history', label: 'All archived history' },
            ]}
          />
        </label>
        {#if search.query.scope === 'snapshot'}
          <label>
            Snapshot
            {#if snapshotsLoading}
              <LoadingSkeleton variant="control" label="Loading archive snapshots" />
            {:else}
            <CustomSelect
              compact
              disabled={search.busy}
              ariaLabel="Search snapshot"
              bind:value={search.query.sequence}
              options={[
                { value: null, label: 'Choose a snapshot' },
                ...snapshots.map((capture) => ({
                  value: capture.sequence,
                  label: `#${capture.sequence} · ${date(capture.committed_at)}`,
                })),
              ]}
            />
            {/if}
          </label>
        {/if}
        <label
          >Captured from<input
            type="date"
            aria-label="Captured from"
            bind:value={search.query.date_from}
          /></label
        >
        <label
          >Captured through<input
            type="date"
            aria-label="Captured through"
            bind:value={search.query.date_to}
          /></label
        >
      </div>
      {#if snapshotsError}<p class="settings-error" role="alert">{snapshotsError}</p>{/if}
      {#if search.query.mode === 'changes'}
        <div class="archive-change-filters">
          <label>
            Change type
            <CustomSelect
              compact
              disabled={search.busy}
              ariaLabel="Change type"
              bind:value={search.query.change_kind}
              options={[
                { value: '', label: 'Any change' },
                { value: 'added', label: 'Contact added' },
                { value: 'changed', label: 'Contact changed' },
                { value: 'removed', label: 'Contact removed' },
              ]}
            />
          </label>
          <label>
            Changed field
            <CustomSelect
              compact
              disabled={search.busy}
              ariaLabel="Changed field"
              bind:value={search.query.changed_field}
              options={searchFields.map(([value, label]) => ({ value, label }))}
            />
          </label>
        </div>
      {/if}
      <div class="archive-rules-heading">
        <strong>Field rules</strong>
        <label>
          Match
          <CustomSelect
            compact
            disabled={search.busy}
            ariaLabel="Rule matching"
            bind:value={search.query.match_mode}
            options={[
              { value: 'all', label: 'All rules' },
              { value: 'any', label: 'Any rule' },
            ]}
          />
        </label>
      </div>
      {#each search.query.rules as rule, index}<ArchiveSearchRule
          {rule}
          {index}
          disabled={search.busy}
          changes={search.query.mode === 'changes'}
          onremove={() => (search.query.rules = search.query.rules.filter((_, i) => i !== index))}
        />{/each}
      <button
        type="button"
        class="archive-add-rule"
        disabled={search.query.rules.length >= 12}
        onclick={() => (search.query.rules = [...search.query.rules, newSearchRule()])}
        ><span class="material-symbols-outlined">add</span>Add a field rule</button
      >
      <p class="archive-search-help">
        {search.query.mode === 'contacts'
          ? 'Every condition is evaluated within one snapshot. Each contact appears once, at its newest matching capture.'
          : 'Rules apply to one change event. Choose Before or After to find values that were removed or added.'}
      </p>
    </fieldset>
    {#if !search.filtersOpen && search.submitted}<div class="archive-query-summary">
        <span class="archive-scope-chip"
          ><span class="material-symbols-outlined"
            >{search.submitted.scope === 'history' ? 'history' : 'inventory_2'}</span
          >{scopeName}</span
        ><span>{submittedAccount}</span>{#if search.submitted.text}<strong
            >“{search.submitted.text}”</strong
          >{/if}{#each search.submitted.rules.slice(0, 3) as rule}<span class="archive-rule-chip"
            >{describeRule(rule)}</span
          >{/each}
        {#if search.submitted.rules.length > 3}<span
            >+{search.submitted.rules.length - 3} more rules</span
          >{/if}
        {#if search.submitted.mode === 'changes'}<span
            >{search.submitted.change_kind
              ? `Contact ${search.submitted.change_kind}`
              : 'Any contact change'}{search.submitted.changed_field !== 'any'
              ? ` · ${searchFieldName(search.submitted.changed_field)}`
              : ''}</span
          >{/if}
        {#if search.submitted.date_from || search.submitted.date_to}<span
            >Captured {search.submitted.date_from || 'from the start'} → {search.submitted
              .date_to || 'now'}</span
          >{/if}
      </div>{/if}
    <div class="archive-search-actions">
      <button class="btn-primary" type="submit" disabled={search.busy}
        ><span class="material-symbols-outlined" aria-hidden="true">search</span>{search.busy
          ? 'Searching…'
          : 'Search archive'}</button
      >
      {#if search.busy}<button class="btn-secondary" type="button" onclick={() => search.cancel()}
          >Cancel search</button
        >{:else}<button
          class="btn-secondary"
          type="button"
          onclick={() => search.reset(app.selected?.id ?? null)}>Clear search</button
        >{/if}
      <span role="status" aria-live="polite">{search.status}</span>
    </div>
  </form>
  {#if search.error}<p class="archive-search-error" role="alert">{search.error}</p>{/if}
  {#if search.changed}<p class="archive-search-notice" role="status">
      Filters changed. Search again to update the results below.
    </p>{/if}
  {#if search.busy && search.hits.length === 0}
    <LoadingSkeleton label="Searching the archive" rows={5} />
  {:else if !search.searched}
    <section class="archive-search-start">
      <h2>What would you like to find?</h2>
      <p>Choose a starting point, adjust the conditions, then search.</p>
      <div class="archive-example-actions">
        <button type="button" class="btn-secondary" onclick={() => example('email')}
          >Find a previous email</button
        >
        <button type="button" class="btn-secondary" onclick={() => example('missing')}
          >Contacts missing a phone</button
        >
        <button type="button" class="btn-secondary" onclick={() => example('labels')}
          >Label membership changes</button
        >
      </div>
    </section>
  {:else if search.searched}
    <div class="archive-results-heading" bind:this={resultsHeading}>
      <div>
        <h2>{search.submitted?.mode === 'changes' ? 'Matching changes' : 'Matching contacts'}</h2>
        <p>Newest matching captures first within each account</p>
      </div>
      <span
        >{search.hits.length} result{search.hits.length === 1 ? '' : 's'}{search.hasMore
          ? ' loaded'
          : ''}</span
      >
    </div>
    {#if search.hits.length === 0}<section class="archive-no-results">
        <h3>No matching records</h3>
        <p>Try fewer rules, a wider date range, or All archived history.</p>
      </section>{:else}
      <div class="archive-results-layout" class:has-preview={search.selected !== null}>
        <ul
          class="archive-results-list"
          aria-label="Archive search results"
          aria-busy={search.busy}
        >
          {#each search.hits as hit (`${hit.account_id}:${hit.resource_name}:${hit.sequence}`)}<li>
              <button
                type="button"
                class="archive-result"
                class:selected={search.selected === hit}
                onclick={(event) => selectResult(hit, event)}
                aria-label={`Preview ${hit.display_name}, snapshot ${hit.sequence}`}
              >
                <span class="archive-result-identity"
                  ><span class="archive-result-avatar" aria-hidden="true"
                    ><span>{hit.display_name[0]?.toUpperCase() ?? '?'}</span
                    >{#if hit.avatar_data_url}<img
                        src={hit.avatar_data_url}
                        alt=""
                        loading="lazy"
                        onerror={(event) =>
                          ((event.currentTarget as HTMLImageElement).style.display = 'none')}
                      />{/if}</span
                  ><span class="archive-result-name"
                    ><strong><SearchMatch text={hit.display_name} {terms} /></strong><span
                      >{search.submitted?.account_id
                        ? (hit.fields.email?.[0] ?? hit.fields.phone?.[0] ?? '')
                        : hit.account_email}</span
                    ></span
                  ></span
                >
                <span class="archive-result-reasons"
                  >{#each hit.reasons.slice(0, 2) as text}<span
                      ><SearchMatch text={reason(text)} {terms} /></span
                    >{/each}</span
                >
                <span class="archive-result-capture"
                  ><span>Snapshot #{hit.sequence} · Rev {hit.version}</span><span
                    >{date(hit.committed_at)}</span
                  >{#if search.submitted?.mode !== 'changes'}<span class="archive-result-status"
                      >{status(hit)}</span
                    >{/if}</span
                >
                <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
              </button>
            </li>{/each}
        </ul>
        {#if search.selected}
          {@const hit = search.selected}
          <aside
            class="archive-result-preview"
            aria-label="Archived result preview"
            bind:this={previewElement}
          >
            <button type="button" class="archive-back-results" onclick={closePreview}
              ><span class="material-symbols-outlined">arrow_back</span>Back to results</button
            >
            <div class="archive-preview-heading">
              <span class="archive-result-avatar archive-preview-avatar" aria-hidden="true"
                ><span>{hit.display_name[0]?.toUpperCase() ?? '?'}</span
                >{#if hit.avatar_data_url}<img
                    src={hit.avatar_data_url}
                    alt=""
                    onerror={(event) =>
                      ((event.currentTarget as HTMLImageElement).style.display = 'none')}
                  />{/if}</span
              >
              <div>
                <h2>{hit.display_name}</h2>
                <p>{hit.account_email}</p>
              </div>
              <button
                class="icon-btn"
                type="button"
                aria-label="Close archived preview"
                onclick={closePreview}><span class="material-symbols-outlined">close</span></button
              >
            </div>
            <p class="archive-preview-date">
              Snapshot #{hit.sequence} · Revision {hit.version}<br />{date(hit.committed_at)}<br
              />{status(hit)}
            </p>
            {#if search.submitted?.mode === 'changes'}<FieldChanges
                before={hit.before}
                after={hit.after}
                labels={new Map(Object.entries(hit.labels))}
                accountId={hit.account_id}
                resourceName={hit.resource_name}
                afterSequence={hit.sequence}
                beforeSequence={hit.before_sequence ?? null}
              />{:else}
              <dl class="archive-preview-fields">
                {#each previewFields(hit) as [key, values]}<div>
                    <dt>{searchFieldName(key)}</dt>
                    <dd>
                      {#each values as value}<span><SearchMatch text={value} {terms} /></span
                        >{/each}
                    </dd>
                  </div>{/each}
              </dl>
            {/if}
            <button
              class="btn-secondary archive-inspect-data"
              type="button"
              onclick={() => {
                dataSide = hit.after ? 'after' : 'before';
                dataOpen = true;
              }}
              ><span class="material-symbols-outlined">data_object</span>View archived data</button
            >
          </aside>
        {/if}
      </div>
      {#if search.hasMore}<div class="archive-load-more">
          <button
            type="button"
            class="btn-secondary"
            disabled={search.busy}
            onclick={() => search.loadMore()}
            >{search.busy ? 'Loading results…' : 'Load more results'}</button
          >
        </div>{/if}
    {/if}
  {/if}
</div>

{#if dataOpen && search.selected}
  <div
    class="modal-overlay"
    use:portal
    use:app.focusDialog
    role="dialog"
    aria-modal="true"
    aria-labelledby="archive-data-title"
    tabindex="-1"
    onclick={(event) => {
      if (event.target === event.currentTarget) dataOpen = false;
    }}
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dataOpen = false;
      }
    }}
  >
    <section class="modal-dialog archive-data-dialog" role="document">
      <header class="modal-header">
        <div>
          <h2 class="modal-title" id="archive-data-title">
            Archived data · {search.selected.display_name}
          </h2>
          <p>Snapshot #{search.selected.sequence} · Revision {search.selected.version}</p>
        </div>
        <button
          type="button"
          class="icon-btn"
          aria-label="Close archived data"
          onclick={() => (dataOpen = false)}
          ><span class="material-symbols-outlined">close</span></button
        >
      </header>
      {#if search.submitted?.mode === 'changes'}<div
          class="archive-data-sides"
          role="group"
          aria-label="Payload side"
        >
          <button
            type="button"
            class="btn-secondary"
            disabled={!search.selected.before}
            aria-pressed={dataSide === 'before'}
            onclick={() => (dataSide = 'before')}>Before change</button
          ><button
            type="button"
            class="btn-secondary"
            disabled={!search.selected.after}
            aria-pressed={dataSide === 'after'}
            onclick={() => (dataSide = 'after')}>After change</button
          >
        </div>{/if}
      <div class="modal-body archive-data-body">
        {#key dataSide}<ContactPayloadViewer
            payload={dataSide === 'before' ? search.selected.before : search.selected.after}
            maxHeight="none"
          />{/key}
      </div>
    </section>
  </div>
{/if}
