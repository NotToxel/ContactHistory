<script lang="ts">
  let {
    label,
    variant = 'list',
    rows = 4,
  }: {
    label: string;
    variant?: 'list' | 'labels' | 'contacts' | 'photo' | 'avatar' | 'map' | 'control';
    rows?: number;
  } = $props();
</script>

<div class="loading-skeleton {variant}" role="status">
  <span class:sr-only={variant !== 'map'} class="loading-caption">
    {#if variant === 'map'}
      <span class="material-symbols-outlined" aria-hidden="true">map</span>
    {/if}
    {label}
  </span>
  <div class="placeholder" aria-hidden="true">
    {#if variant === 'map'}
      <div class="map-controls"><i></i><i></i><i></i></div>
    {:else if variant === 'photo' || variant === 'avatar' || variant === 'control'}
      <i class="surface"></i>
    {:else}
      {#each Array(rows) as _, index}
        <div class="skeleton-row" style:--line-width={`${52 + (index * 13) % 32}%`}>
          <i class="leading"></i>
          <div class="lines"><i></i>{#if variant !== 'labels'}<i></i>{/if}</div>
          {#if variant === 'contacts'}<i class="column"></i><i class="column"></i>{/if}
          {#if variant !== 'list'}<i class="trailing"></i>{/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .loading-skeleton {
    min-width: 0;
    --skeleton-fill: var(--google-surface-hover);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  i {
    display: block;
    background: var(--skeleton-fill);
    border-radius: 6px;
  }
  .placeholder {
    animation: skeleton-pulse 1.6s ease-in-out 180ms infinite alternate;
  }
  .skeleton-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 58px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--google-border);
  }
  .skeleton-row:last-child {
    border-bottom: 0;
  }
  .leading {
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 50%;
  }
  .lines {
    display: grid;
    flex: 1;
    gap: 8px;
    min-width: 0;
  }
  .lines i {
    width: var(--line-width);
    height: 10px;
  }
  .lines i + i {
    width: 48%;
    height: 8px;
  }
  .trailing {
    width: 24px;
    height: 9px;
  }
  .labels .skeleton-row {
    min-height: 38px;
    border: 0;
  }
  .labels .leading {
    width: 15px;
    height: 15px;
  }
  .contacts .lines {
    flex: 1.5;
  }
  .contacts .column {
    flex: 1;
    height: 10px;
    margin-inline-end: clamp(10px, 4vw, 70px);
  }
  .control .surface {
    width: 100%;
    height: 38px;
    border: 1px solid var(--google-border);
    border-radius: 8px;
  }
  .photo .surface {
    min-height: 120px;
    height: var(--photo-skeleton-height, clamp(160px, 32vh, 320px));
    border-radius: 12px;
  }
  .avatar {
    width: 100%;
  }
  .avatar .surface {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
  }
  .map {
    position: relative;
    display: grid;
    flex: 1;
    min-height: 240px;
    place-items: center;
    overflow: hidden;
    background: var(--google-surface);
  }
  .map .placeholder {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(var(--google-border) 1px, transparent 1px),
      linear-gradient(90deg, var(--google-border) 1px, transparent 1px);
    background-size: 72px 72px;
    mask-image: radial-gradient(ellipse, #000 30%, transparent 100%);
  }
  .map-controls {
    display: flex;
    gap: 4px;
    margin: 14px;
  }
  .map-controls i {
    width: 30px;
    height: 30px;
  }
  .map .loading-caption {
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border: 1px solid var(--google-border);
    border-radius: 10px;
    background: var(--surface-base);
    color: var(--google-text-secondary);
    font-size: 13px;
  }
  .map .material-symbols-outlined {
    color: var(--google-blue);
    font-size: 20px;
  }
  @keyframes skeleton-pulse {
    to { opacity: 0.55; }
  }
  @media (prefers-reduced-motion: reduce) {
    .placeholder {
      animation: none;
    }
  }
</style>
