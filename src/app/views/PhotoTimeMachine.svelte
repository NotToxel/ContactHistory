<script lang="ts">
  import LoadingSkeleton from '../../lib/LoadingSkeleton.svelte';
  import CustomSelect from '../../lib/CustomSelect.svelte';
  import { api } from '../../lib/ipc';
  import { save } from '@tauri-apps/plugin-dialog';
  import { tick, untrack } from 'svelte';
  import {
    loadPhotoHistory,
    photoHistoryFrames,
    photoHistoryLabel,
    type PhotoHistoryEntry,
  } from '../../lib/photo-history';
  import type { AppModel } from '../model.svelte';
  import '../../styles/photo-time-machine.css';

  let { app }: { app: AppModel } = $props();
  let entries = $state<PhotoHistoryEntry[]>([]);
  let loading = $state(false);
  let error = $state('');
  let source = $state('all');
  let showGaps = $state(false);
  let index = $state(0);
  let playing = $state(false);
  let compare = $state(false);
  let original = $state<string | null>(null);
  let previousOriginal = $state<string | null>(null);
  let originalLoading = $state(false);
  let originalError = $state('');
  let retry = $state(0);
  let saving = $state(false);
  let stage: HTMLDivElement | undefined = $state();
  let filmstrip: HTMLDivElement | undefined = $state();
  const frames = $derived(photoHistoryFrames(entries, source, showGaps));
  const selected = $derived(frames[Math.min(index, Math.max(0, frames.length - 1))]);
  const previous = $derived(compare && index > 0 ? frames[index - 1] : undefined);
  const identity = $derived(`${app.selected?.id ?? ''}:${app.detail?.resource_name ?? ''}`);
  const photoCount = $derived(frames.filter((frame) => frame.status === 'available').length);

  $effect(() => {
    void selected?.id;
    const strip = filmstrip;
    if (!strip) return;
    void tick().then(() => {
      const active = strip.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!active) return;
      if (
        active.offsetLeft < strip.scrollLeft ||
        active.offsetLeft + active.offsetWidth > strip.scrollLeft + strip.clientWidth
      )
        strip.scrollLeft = Math.max(
          0,
          active.offsetLeft - strip.clientWidth / 2 + active.offsetWidth / 2,
        );
    });
  });

  function ownNavigation(node: HTMLElement) {
    const handle = (event: KeyboardEvent) => {
      // Timeline controls retain native keyboard behavior without navigating contacts.
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'j', 'k'].includes(event.key))
        event.stopPropagation();
    };
    node.addEventListener('keydown', handle);
    return { destroy: () => node.removeEventListener('keydown', handle) };
  }

  $effect(() => {
    void identity;
    entries = [];
    index = 0;
    playing = false;
    source = 'all';
    showGaps = false;
    compare = false;
  });
  $effect(() => {
    const account = app.selected?.id;
    const resource = app.detail?.resource_name;
    const refresh = app.captures[0]?.sequence;
    void refresh;
    void retry;
    if (!account || !resource) return;
    let cancelled = false;
    loading = true;
    error = '';
    const initialSource = untrack(() => source);
    const initialGaps = untrack(() => showGaps);
    loadPhotoHistory(account, resource)
      .then((result) => {
        if (!cancelled) {
          entries = result;
          index = Math.max(0, photoHistoryFrames(result, initialSource, initialGaps).length - 1);
        }
      })
      .catch((reason) => {
        if (!cancelled) error = String(reason);
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });
    return () => {
      cancelled = true;
    };
  });
  $effect(() => {
    const account = app.selected?.id;
    const resource = app.detail?.resource_name;
    const current = selected;
    const prior = previous;
    original = null;
    previousOriginal = null;
    originalError = '';
    if (!account || !resource || !current) return;
    let cancelled = false;
    originalLoading = current.status === 'available' || prior?.status === 'available';
    const resolve = async (frame: PhotoHistoryEntry | undefined): Promise<string | null> => {
      if (!frame || frame.status !== 'available') return null;
      const media = await api.media(account, frame.first_sequence, resource);
      const item = media.find((m) => m.source_url === frame.source_url && m.data_url);
      if (!item?.data_url) throw new Error('The original photo is unavailable in this archive.');
      return item.data_url;
    };
    Promise.all([resolve(current), resolve(prior)])
      .then(([photo, before]) => {
        if (!cancelled) {
          original = photo;
          previousOriginal = before;
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          playing = false;
          originalError = String(reason);
        }
      })
      .finally(() => {
        if (!cancelled) originalLoading = false;
      });
    return () => {
      cancelled = true;
    };
  });
  $effect(() => {
    if (!playing || frames.length < 2 || originalLoading) return;
    const currentIndex = index;
    const timer = setTimeout(() => {
      if (currentIndex >= frames.length - 1) playing = false;
      else index = currentIndex + 1;
    }, 1800);
    return () => clearTimeout(timer);
  });

  const date = (value: string) =>
    new Date(value).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  function seek(value: number) {
    playing = false;
    index = value;
  }
  function changeFilter() {
    playing = false;
    compare = false;
    index = Math.max(0, photoHistoryFrames(entries, source, showGaps).length - 1);
  }
  async function present() {
    if (!stage?.requestFullscreen) {
      app.showToast('Full-screen presentation is unavailable in this window.');
      return;
    }
    try {
      await stage.requestFullscreen();
      stage.focus();
    } catch {
      app.showToast('Full-screen presentation is unavailable in this window.');
    }
  }
  async function download() {
    if (!original || !selected || !app.detail || !app.selected || saving) return;
    const data = original,
      account = app.selected.id,
      sequence = selected.first_sequence;
    const ext = original.startsWith('data:image/jpeg')
      ? 'jpg'
      : original.startsWith('data:image/webp')
        ? 'webp'
        : original.startsWith('data:image/gif')
          ? 'gif'
          : 'png';
    saving = true;
    try {
      const destination = await save({
        title: 'Save archived original',
        defaultPath: `${app.getDisplayName(app.detail).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}-snapshot-${sequence}.${ext}`,
        filters: [{ name: 'Original image', extensions: [ext] }],
      });
      if (destination) {
        await api.exportSinglePhoto(account, sequence, data, destination, null);
        app.showToast('Archived original saved.');
      }
    } catch (reason) {
      app.showToast(`Could not save the archived original: ${String(reason)}`);
    } finally {
      saving = false;
    }
  }
</script>

<section class="photo-machine" aria-label="Photo time machine" use:ownNavigation>
  <div class="photo-machine-body">
    {#if loading}
      <LoadingSkeleton variant="photo" label="Loading photo history" />
      <LoadingSkeleton variant="labels" label="Loading photo timeline" rows={1} />
    {:else if error}
      <div class="photo-machine-message" role="alert">
        <span class="material-symbols-outlined" aria-hidden="true">image_not_supported</span>
        <h3>Photo history couldn’t be loaded</h3>
        <p>{error}</p>
        <button class="photo-machine-button" onclick={() => (retry += 1)}>Try again</button>
      </div>
    {:else if !entries.some((entry) => entry.status === 'available' || entry.status === 'unavailable')}
      <div class="photo-machine-message">
        <span class="material-symbols-outlined" aria-hidden="true">no_photography</span>
        <h3>No archived photos yet</h3>
        <p>
          This contact has no photos preserved in the archive. Photos will appear here after a
          capture includes them.
        </p>
      </div>
    {:else}
      <div class="photo-machine-options">
        <div class="photo-machine-filters">
          <div class="photo-machine-source">
            <CustomSelect
              compact
              ariaLabel="Photo source"
              bind:value={source}
              onchange={changeFilter}
              options={[
                { value: 'all', label: 'All sources', icon: 'filter_list' },
                { value: 'contact', label: 'Contact photos', icon: 'filter_list' },
                { value: 'profile', label: 'Google profile photos', icon: 'filter_list' },
                { value: 'other', label: 'Other photos', icon: 'filter_list' },
              ]}
            />
          </div>
          <label class="photo-machine-gap-chip" class:active={showGaps}>
            <input type="checkbox" bind:checked={showGaps} onchange={changeFilter} />
            <span class="material-symbols-outlined" aria-hidden="true"
              >{showGaps ? 'check' : 'hide_image'}</span
            >
            Include gaps
          </label>
        </div>
        <button
          class="photo-machine-button photo-machine-compare"
          aria-label="Compare previous photo"
          aria-pressed={compare && index > 0}
          disabled={!selected || index === 0}
          onclick={() => {
            compare = !compare;
            playing = false;
          }}
        >
          <span class="material-symbols-outlined" aria-hidden="true">compare</span>
          Compare previous
        </button>
      </div>
      {#if selected}
        <div
          class="photo-machine-stage"
          class:comparing={previous}
          bind:this={stage}
          role="slider"
          aria-label="Archived photo presentation"
          aria-valuemin={1}
          aria-valuemax={frames.length}
          aria-valuenow={Math.min(index + 1, frames.length)}
          aria-valuetext={`${date(selected.first_seen)}, ${photoHistoryLabel(selected)}`}
          tabindex="0"
          onkeydown={(event) => {
            if (
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
            ) {
              event.preventDefault();
              event.stopPropagation();
              seek(
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? frames.length - 1
                    : Math.max(
                        0,
                        Math.min(frames.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)),
                      ),
              );
            }
          }}
        >
          {#if previous}
            <figure>
              {#if previousOriginal || previous.thumbnail_data_url}
                <img
                  src={previousOriginal || previous.thumbnail_data_url || ''}
                  alt="Previous captured appearance"
                />
              {:else}
                <div class="photo-machine-placeholder">
                  <span class="material-symbols-outlined" aria-hidden="true">hide_image</span>
                  <p>{photoHistoryLabel(previous)}</p>
                </div>
              {/if}
              <figcaption>Previous · {date(previous.first_seen)}</figcaption>
            </figure>
          {/if}
          <figure>
            {#if original || selected.thumbnail_data_url}
              {#key selected.id}
                <img
                  src={original || selected.thumbnail_data_url || ''}
                  alt="{app.detail
                    ? app.getDisplayName(app.detail)
                    : 'Contact'} — {photoHistoryLabel(selected)} captured {date(
                    selected.first_seen,
                  )}"
                />
              {/key}
            {:else}
              <div class="photo-machine-placeholder">
                <span class="material-symbols-outlined" aria-hidden="true">hide_image</span>
                <p>{photoHistoryLabel(selected)}</p>
                {#if selected.status === 'unavailable'}<small
                    >The original image wasn’t preserved in this archive.</small
                  >{/if}
              </div>
            {/if}
            <figcaption>
              {previous ? 'Selected' : photoHistoryLabel(selected)} · {date(selected.first_seen)}
            </figcaption>
          </figure>
          {#if originalLoading}<span class="photo-machine-loading" role="status">
              <span class="material-symbols-outlined spin" aria-hidden="true">progress_activity</span>
              Loading original…
            </span>{/if}
        </div>
        {#if originalError}<p class="photo-machine-error" role="alert">
            {originalError} The archived preview may still be shown.
          </p>{/if}
        <div class="photo-machine-summary">
          <div class="photo-machine-caption" aria-live="polite">
            <strong>{date(selected.first_seen)}</strong>
            <span
              >{photoHistoryLabel(selected)} · {selected.observations > 1
                ? `Observed through ${date(selected.last_seen)} · ${selected.observations} snapshots`
                : `Snapshot #${selected.first_sequence}`}</span
            >
          </div>
          <div class="photo-machine-actions">
            <button
              class="photo-machine-button"
              disabled={!original || originalLoading || saving}
              onclick={download}
            >
              <span class="material-symbols-outlined" aria-hidden="true">download</span>{saving
                ? 'Saving…'
                : 'Save original'}
            </button>
            <button class="photo-machine-button" onclick={present}>
              <span class="material-symbols-outlined" aria-hidden="true">fullscreen</span>Full
              screen
            </button>
          </div>
        </div>
        <div class="photo-machine-timeline">
          <div class="photo-machine-controls">
            <div class="photo-machine-transport" role="group" aria-label="Photo playback">
              <button
                class="icon-btn"
                disabled={index === 0}
                aria-label="Previous photo"
                onclick={() => seek(index - 1)}
                ><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span
                ></button
              >
              <button
                class="photo-machine-play"
                disabled={frames.length < 2}
                aria-label={playing ? 'Pause photo slideshow' : 'Play photo slideshow'}
                onclick={() => {
                  if (!playing && index >= frames.length - 1) index = 0;
                  playing = !playing;
                }}
                ><span class="material-symbols-outlined" aria-hidden="true"
                  >{playing ? 'pause' : 'play_arrow'}</span
                ></button
              >
              <button
                class="icon-btn"
                disabled={index >= frames.length - 1}
                aria-label="Next photo"
                onclick={() => seek(index + 1)}
                ><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span
                ></button
              >
            </div>
            <input
              class="photo-machine-scrubber"
              type="range"
              min="0"
              max={Math.max(0, frames.length - 1)}
              value={Math.min(index, frames.length - 1)}
              disabled={frames.length < 2}
              aria-label="Photo timeline"
              aria-valuetext={`${index + 1} of ${frames.length}, ${date(selected.first_seen)}`}
              oninput={(event) => seek(Number(event.currentTarget.value))}
            />
            <span class="photo-machine-counter"
              >{Math.min(index + 1, frames.length)} / {frames.length}</span
            >
          </div>
          <div
            class="photo-machine-filmstrip"
            aria-label="Photo timeline frames"
            bind:this={filmstrip}
          >
            {#each frames as frame, frameIndex (frame.id)}
              <button
                class="photo-machine-frame"
                class:active={frame.id === selected.id}
                aria-pressed={frame.id === selected.id}
                aria-label={`${photoHistoryLabel(frame)}, ${date(frame.first_seen)}`}
                onclick={() => seek(frameIndex)}
              >
                {#if frame.thumbnail_data_url}<img
                    src={frame.thumbnail_data_url}
                    alt=""
                    loading="lazy"
                  />{:else}<span class="material-symbols-outlined" aria-hidden="true"
                    >hide_image</span
                  >{/if}
                <span>{date(frame.first_seen)}</span>
              </button>
            {/each}
          </div>
          <p class="photo-machine-footnote">
            <span>{photoCount} archived photo{photoCount === 1 ? '' : 's'}</span><span
              >Dates reflect archive captures, not when photos were taken.</span
            >
          </p>
        </div>
      {:else}
        <div class="photo-machine-message">
          <span class="material-symbols-outlined" aria-hidden="true">filter_alt_off</span>
          <h3>No photos match these filters</h3>
          <p>Choose another source or include missing-photo gaps.</p>
          <button
            class="photo-machine-button"
            onclick={() => {
              source = 'all';
              showGaps = true;
              changeFilter();
            }}>Show all photo history</button
          >
        </div>
      {/if}
    {/if}
  </div>
</section>
