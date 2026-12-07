<script lang="ts">
  import LoadingSkeleton from '../../lib/LoadingSkeleton.svelte';
  import { api, type ContactHistoryEntry, type ContactSnapshotEntry } from '../../lib/ipc';
  import {
    buildFieldHistory,
    groupFieldHistory,
    historicalFieldValues,
    historyFields,
    type HistoryField,
    type FieldHistorySpan,
  } from '../../lib/field-history';
  import type { AppModel } from '../model.svelte';
  import '../../styles/field-history.css';

  let {
    app,
    field,
    anchor,
    onclose,
  }: {
    app: AppModel;
    field: HistoryField;
    anchor: HTMLElement | null;
    onclose: () => void;
  } = $props();
  let history = $state<ContactHistoryEntry[]>([]);
  let snapshots = $state<ContactSnapshotEntry[]>([]);
  let loading = $state(true);
  let error = $state('');
  let retry = $state(0);
  let expanded = $state(false);
  let resultLimit = $state(30);
  let copied = $state('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  function shortDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
  }
  function observationLabel(span: FieldHistorySpan) {
    return `First observed ${app.formatCaptureTime(span.first.committed_at)}. Last observed ${app.formatCaptureTime(span.last.committed_at)}.${span.endedAt ? ` Absent by ${app.formatCaptureTime(span.endedAt.committed_at)}.` : ''}`;
  }
  function inDisplayedSnapshot(span: FieldHistorySpan) {
    const sequence = app.previewSequence ?? app.capture?.sequence;
    return (
      span.presentInDisplayed &&
      (sequence == null ||
        (sequence >= span.first.sequence && (!span.endedAt || sequence < span.endedAt.sequence)))
    );
  }
  const spans = $derived(buildFieldHistory(history, snapshots, field, app.detail?.payload ?? null));
  const variedLabels = $derived(new Set(spans.map((span) => span.label)).size > 1);
  const multiple = $derived(
    history.some((entry) => historicalFieldValues(entry.after, field).length > 1),
  );
  const selectedKey = $derived(
    historicalFieldValues(app.detail?.payload ?? null, field)[
      Number(anchor?.dataset.historyRow?.split('-').at(-1) ?? 0)
    ]?.key,
  );
  const groups = $derived(
    groupFieldHistory(spans).sort(
      (a, b) => Number(b.key === selectedKey) - Number(a.key === selectedKey),
    ),
  );
  const shown = $derived(spans.slice(0, expanded ? resultLimit : 4));
  const shownGroups = $derived(groups.slice(0, expanded ? resultLimit : 4));
  const remaining = $derived(
    multiple ? groups.length - shownGroups.length : spans.length - shown.length,
  );
  const fieldLabel = $derived(historyFields.find((f) => f[0] === field)?.[1] ?? 'Field');
  $effect(() => {
    field;
    anchor;
    expanded = false;
    resultLimit = 30;
    copied = '';
  });

  $effect(() => {
    const accountId = app.selected?.id;
    const resourceName = app.detail?.resource_name;
    retry;
    if (!accountId || !resourceName) return;
    let cancelled = false;
    loading = true;
    error = '';
    history = [];
    snapshots = [];
    Promise.all([
      api.contactHistory(accountId, resourceName),
      api.contactSnapshots(accountId, resourceName),
    ])
      .then(([entries, observations]) => {
        if (cancelled) return;
        history = entries;
        snapshots = observations;
      })
      .catch((e) => {
        if (!cancelled) error = `Could not load field history: ${String(e)}`;
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });
    return () => {
      cancelled = true;
      clearTimeout(copyTimer);
    };
  });

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      copied = key;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copied = '';
      }, 1800);
    } catch {
      app.showToast('Could not copy. Select the value and copy it manually.');
    }
  }
  function openPopover(node: HTMLElement) {
    function position() {
      if (!anchor?.isConnected) return onclose();
      const rect = anchor.getBoundingClientRect();
      const fieldRect =
        anchor.closest('.field-item')?.querySelector('.field-content')?.getBoundingClientRect() ??
        rect;
      if (rect.bottom < 0 || rect.top > window.innerHeight) return onclose();
      const width = node.offsetWidth;
      const height = node.offsetHeight;
      const below = window.innerHeight - rect.bottom - 12;
      const top =
        below >= Math.min(height, 280) || below >= rect.top
          ? Math.min(rect.bottom + 8, window.innerHeight - height - 12)
          : rect.top - height - 8;
      node.style.left =
        Math.max(12, Math.min(fieldRect.left, window.innerWidth - width - 12)) + 'px';
      node.style.top = Math.max(12, top) + 'px';
    }
    node.showPopover();
    position();
    node.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(node);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return {
      destroy() {
        observer.disconnect();
        window.removeEventListener('resize', position);
        window.removeEventListener('scroll', position, true);
      },
    };
  }
</script>

{#key anchor}
  <div
    id="field-history-panel"
    class="field-history-panel"
    popover="auto"
    role="dialog"
    aria-modal="false"
    aria-labelledby="field-history-title"
    aria-busy={loading}
    tabindex="-1"
    use:openPopover
    ontoggle={(event) => {
      if (event.newState === 'closed' && event.currentTarget.isConnected) onclose();
    }}
    onkeydown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        onclose();
      }
    }}
  >
    <header class="field-history-heading">
      <button
        class="field-history-icon field-history-help"
        type="button"
        aria-label="About field history"
        title="Dates show when values were captured, not when they changed. Separate entries mark a value returning after a gap."
        onclick={() =>
          app.showToast(
            'Dates show when values were captured, not when they changed. Separate entries mark a value returning after a gap.',
          )}><span class="material-symbols-outlined">history</span></button
      >
      <h3 id="field-history-title">{fieldLabel} history</h3>
      <button
        class="field-history-icon"
        type="button"
        aria-label="Close field history"
        onclick={onclose}
      >
        <span class="material-symbols-outlined">close</span>
      </button>
    </header>
    {#if loading}
      <LoadingSkeleton label="Loading field history" />
    {:else if error}
      <div class="field-history-status" role="alert">
        <p>{error}</p>
        <button type="button" class="field-history-text-button" onclick={() => retry++}
          >Try again</button
        >
      </div>
    {:else if !spans.length}
      <p class="field-history-status">No archived values for this field yet.</p>
    {:else}
      <div class="field-history-results" role="list" aria-label="Historical values">
        {#if multiple}
          {#each shownGroups as group (group.key)}
            <details class="field-history-group" open={group.key === selectedKey}>
              <summary>
                <span
                  class="material-symbols-outlined field-history-status-icon"
                  class:field-history-status-icon--current={group.presentInDisplayed}
                  aria-label={group.presentInDisplayed
                    ? 'In selected snapshot'
                    : 'Historical value'}
                >
                  {group.presentInDisplayed ? 'check_circle' : 'history'}
                </span>
                <span class="field-history-group-text">
                  <span class="field-history-value-text">{group.value}</span>
                  {#if group.label !== 'Other'}<span class="field-history-label">{group.label}</span
                    >{/if}
                </span>
                <span class="field-history-group-date"
                  >{shortDate(group.spans[0].last.committed_at)}</span
                >
                <span class="material-symbols-outlined field-history-chevron">expand_more</span>
              </summary>
              {#each group.spans as span (`${span.key}:${span.first.sequence}`)}
                {@render observation(span, true)}
              {/each}
            </details>
          {/each}
        {:else}
          {#each shown as span (`${span.key}:${span.first.sequence}`)}
            {@render observation(span)}
          {/each}
        {/if}
      </div>
      {#if remaining > 0}
        <button
          type="button"
          class="field-history-text-button field-history-more"
          onclick={() => {
            if (!expanded) expanded = true;
            else resultLimit += 30;
          }}
        >
          Show more history ({remaining})
        </button>
      {/if}
    {/if}
  </div>
{/key}

{#snippet observation(span: FieldHistorySpan, compact = false)}
  <article
    class="field-history-value"
    class:field-history-value--current={inDisplayedSnapshot(span)}
    role="listitem"
  >
    <span
      class="material-symbols-outlined field-history-status-icon"
      class:field-history-status-icon--current={inDisplayedSnapshot(span)}
      aria-label={compact
        ? 'Captured period'
        : inDisplayedSnapshot(span)
          ? 'In selected snapshot'
          : 'Historical value'}
    >
      {compact ? 'date_range' : inDisplayedSnapshot(span) ? 'check_circle' : 'history'}
    </span>
    {#if !compact}
      <div class="field-history-value-top">
        <p class="field-history-value-text">{span.value}</p>
      </div>
    {/if}
    <div class="field-history-meta">
      <span
        class="field-history-dates"
        title={observationLabel(span)}
        aria-label={observationLabel(span)}
      >
        <span>{shortDate(span.first.committed_at)}</span
        >{#if span.first.sequence !== span.last.sequence}
          <span>– {shortDate(span.last.committed_at)}</span>{/if}
      </span>
      {#if !compact && variedLabels && !['Other', 'Birthday'].includes(span.label)}<span
          class="field-history-label">{span.label}</span
        >{/if}
      <div class="field-history-value-actions">
        <button
          type="button"
          class="field-history-icon"
          aria-label={copied === `${span.key}:${span.first.sequence}`
            ? 'Copied value'
            : 'Copy value'}
          title={copied === `${span.key}:${span.first.sequence}` ? 'Copied' : 'Copy value'}
          onclick={() => copy(span.value, `${span.key}:${span.first.sequence}`)}
        >
          <span class="material-symbols-outlined"
            >{copied === `${span.key}:${span.first.sequence}` ? 'check' : 'content_copy'}</span
          >
        </button>
        <button
          type="button"
          class="field-history-icon"
          aria-label={app.detail?.version === span.entry.version
            ? 'Viewing this snapshot'
            : `View snapshot #${span.entry.sequence}`}
          title={app.detail?.version === span.entry.version
            ? 'Viewing this snapshot'
            : `View snapshot #${span.entry.sequence}`}
          disabled={app.previewBusy || app.detail?.version === span.entry.version}
          onclick={async () => {
            await app.previewContactRevision(span.entry);
            if (app.detail?.version === span.entry.version) onclose();
          }}
        >
          <span class="material-symbols-outlined">visibility</span>
        </button>
      </div>
    </div>
  </article>
{/snippet}
