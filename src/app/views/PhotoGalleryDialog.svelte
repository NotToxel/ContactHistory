<script lang="ts">
  import { getContactPhotos } from '../../lib/photos';
  import PhotoTimeMachine from './PhotoTimeMachine.svelte';

  import type { AppModel } from '../model.svelte';
  let { app }: { app: AppModel } = $props();
  let photoView = $state<'snapshot' | 'history'>('snapshot');

  function navigateTabs(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    app.photoInfoTooltip = null;
    photoView =
      event.key === 'Home'
        ? 'snapshot'
        : event.key === 'End'
          ? 'history'
          : photoView === 'snapshot'
            ? 'history'
            : 'snapshot';
    const tabs = event.currentTarget as HTMLElement;
    (tabs.querySelector(`[aria-controls="photos-${photoView}-panel"]`) as HTMLElement)?.focus();
  }

  $effect(() => {
    void app.showPhotosModal;
    void app.detail?.resource_name;
    photoView = 'snapshot';
  });
</script>

{#if app.showPhotosModal && app.detail}
  {@const contactPhotos = getContactPhotos(app.detail, app.media, app.previewSequence === null ? app.avatarMap : {})}
  <div
    class="modal-overlay"
    use:app.focusDialog
    role="dialog"
    aria-modal="true"
    aria-labelledby="photos-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) {
        app.showPhotosModal = false;
        app.photoInfoTooltip = null;
      }
    }}
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        app.showPhotosModal = false;
        app.photoInfoTooltip = null;
      }
    }}
  >
    <div class="modal-dialog photos-dialog" role="document">
      <div class="modal-header photos-modal-header">
        <div class="photos-modal-title-group">
          <h2 class="modal-title" id="photos-modal-title">Photos</h2>
          <p>
            {app.getDisplayName(app.detail)} <span aria-hidden="true">·</span>
            {photoView === 'snapshot'
              ? `Snapshot #${app.previewSequence ?? app.capture?.sequence ?? '—'}`
              : 'All captured snapshots'}
          </p>
        </div>
        <button
          class="icon-btn"
          aria-label="Close photos dialog"
          onclick={() => {
            app.showPhotosModal = false;
            app.photoInfoTooltip = null;
          }}
        >
          <span class="material-symbols-outlined">close</span>
        </button>
      </div>
      <div
        class="photos-view-switch"
        role="tablist"
        tabindex="-1"
        aria-label="Photo view"
        onkeydown={navigateTabs}
      >
        <button
          type="button"
          role="tab"
          id="photos-snapshot-tab"
          aria-controls="photos-snapshot-panel"
          aria-selected={photoView === 'snapshot'}
          tabindex={photoView === 'snapshot' ? 0 : -1}
          onclick={() => {
            photoView = 'snapshot';
            app.photoInfoTooltip = null;
          }}
          ><span class="material-symbols-outlined" aria-hidden="true">photo</span>Selected snapshot</button
        >
        <button
          type="button"
          role="tab"
          id="photos-history-tab"
          aria-controls="photos-history-panel"
          aria-selected={photoView === 'history'}
          tabindex={photoView === 'history' ? 0 : -1}
          onclick={() => {
            photoView = 'history';
            app.photoInfoTooltip = null;
          }}
          ><span class="material-symbols-outlined" aria-hidden="true">history</span>Photo time
          machine</button
        >
      </div>
      <div
        class="modal-body photos-modal-body"
        role="tabpanel"
        id="photos-{photoView}-panel"
        aria-labelledby="photos-{photoView}-tab"
        tabindex="0"
      >
        {#if photoView === 'history'}
          <PhotoTimeMachine {app} />
        {:else if contactPhotos.length === 0}
          <div class="photos-empty-state">
            <span class="material-symbols-outlined photos-empty-icon" aria-hidden="true"
              >no_photography</span
            >
            <h3>No photo in this snapshot</h3>
            <p class="photos-empty-text">Earlier snapshots may still have a photo.</p>
            <button class="photos-history-link" onclick={() => (photoView = 'history')}
              >Explore photo history<span class="material-symbols-outlined" aria-hidden="true"
                >arrow_forward</span
              ></button
            >
          </div>
        {:else}
          <div class="photos-modal-grid">
            {#each contactPhotos as photo}
              <div class="photo-card" aria-label={photo.label}>
                <div class="photo-circle" class:empty-avatar={!photo.displayUrl}>
                  {#if photo.displayUrl}
                    <img src={photo.displayUrl} alt={photo.label} />
                  {:else}
                    <span class="material-symbols-outlined" aria-hidden="true">no_photography</span>
                  {/if}
                </div>
                <div class="photo-label-row">
                  <span class="photo-label">{photo.label}</span>
                  {#if photo.type === 'profile'}
                    {@const infoText = photo.sourceEmail
                      ? `This profile picture comes from the account for: ${photo.sourceEmail}`
                      : 'This profile picture comes from a linked Google Account'}
                    <button
                      type="button"
                      class="photo-info-icon material-symbols-outlined"
                      aria-label={infoText}
                      onclick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        app.photoInfoTooltip = {
                          text: infoText,
                          x: rect.left + rect.width / 2,
                          y: rect.top - 10,
                        };
                      }}
                      onmouseenter={(e) => {
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        app.photoInfoTooltip = {
                          text: infoText,
                          x: rect.left + rect.width / 2,
                          y: rect.top - 10,
                        };
                      }}
                      onmouseleave={() => {
                        app.photoInfoTooltip = null;
                      }}
                      onfocus={(e) => {
                        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        app.photoInfoTooltip = {
                          text: infoText,
                          x: rect.left + rect.width / 2,
                          y: rect.top - 10,
                        };
                      }}
                      onblur={() => {
                        app.photoInfoTooltip = null;
                      }}>info</button
                    >
                  {/if}
                </div>
                {#if !photo.displayUrl}<small>Photo not saved in this snapshot.</small>{/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <!-- Photo info tooltip — rendered inside the fixed overlay so it is never clipped -->
    {#if app.photoInfoTooltip}
      <div
        class="photo-info-popover"
        style="left: {app.photoInfoTooltip.x}px; top: {app.photoInfoTooltip.y}px;"
        role="tooltip"
      >
        {app.photoInfoTooltip.text}
      </div>
    {/if}
  </div>
{/if}
