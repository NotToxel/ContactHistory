<script lang="ts">
  import MapFilterChips from './MapFilterChips.svelte';
  import { addressKindLabel, type MapFilters } from './contact-map';
  let {
    scope = $bindable('all'),
    match = $bindable('phrase'),
    addressType = $bindable('all'),
    location = $bindable('all'),
    photo = $bindable('all'),
    favorites = $bindable(false),
    notes = $bindable(false),
    inView = $bindable(false),
    open = $bindable(false),
    types,
  }: {
    scope?: NonNullable<MapFilters['searchScope']>;
    match?: NonNullable<MapFilters['searchMatch']>;
    addressType?: string;
    location?: NonNullable<MapFilters['location']>;
    photo?: NonNullable<MapFilters['photo']>;
    favorites?: boolean;
    notes?: boolean;
    inView?: boolean;
    open?: boolean;
    types: string[];
  } = $props();
  let category = $state('text');
  let trigger: HTMLButtonElement;
  let panel: HTMLElement;
  const id = $props.id();
  const categories = [
    { value: 'text', label: 'Text' },
    { value: 'contacts', label: 'Contacts' },
  ];
  function close() {
    open = false;
    trigger.focus();
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      open &&
      event.key === 'Escape' &&
      event.target instanceof Node &&
      panel.contains(event.target)
    ) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }}
/>

<button
  type="button"
  class="secondary-btn map-search-options-trigger"
  bind:this={trigger}
  aria-expanded={open}
  aria-controls={id}
  onclick={() => (open = !open)}
>
  <span class="material-symbols-outlined" aria-hidden="true">tune</span>Filters
</button>
<section
  {id}
  bind:this={panel}
  class="map-search-options"
  hidden={!open}
  aria-label="Search filters"
>
  <div class="map-search-options-heading">
    <div class="map-filter-categories" role="tablist" aria-label="Filter categories">
      {#each categories as item, index}
        <button
          type="button"
          role="tab"
          id={`${id}-${item.value}`}
          aria-selected={category === item.value}
          aria-controls={`${id}-content`}
          tabindex={category === item.value ? 0 : -1}
          onclick={() => (category = item.value)}
          onkeydown={(event) => {
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? categories.length - 1
                  : (index + (event.key === 'ArrowRight' ? 1 : categories.length - 1)) %
                    categories.length;
            category = categories[next].value;
            document.getElementById(`${id}-${category}`)?.focus();
          }}>{item.label}</button
        >
      {/each}
    </div>
    <button
      type="button"
      class="map-search-icon-button"
      aria-label="Close search filters"
      onclick={close}
    >
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </button>
  </div>
  <div id={`${id}-content`} role="tabpanel" aria-labelledby={`${id}-${category}`} tabindex="0">
    {#if category === 'text'}
      <MapFilterChips
        label="Search in"
        value={scope}
        options={[
          { value: 'all', label: 'All fields' },
          { value: 'names', label: 'Names' },
          { value: 'addresses', label: 'Addresses' },
          { value: 'notes', label: 'Notes' },
        ]}
        onchange={(value) => (scope = value as typeof scope)}
      />
      <MapFilterChips
        label="Match"
        value={match}
        options={[
          { value: 'phrase', label: 'Exact phrase' },
          { value: 'all', label: 'All words' },
          { value: 'any', label: 'Any word' },
        ]}
        onchange={(value) => (match = value as typeof match)}
      />
    {:else}
      <MapFilterChips
        label="Address"
        value={addressType}
        options={[
          { value: 'all', label: 'Any' },
          ...types.map((value) => ({ value, label: addressKindLabel(value) })),
        ]}
        onchange={(value) => (addressType = value)}
      />
      <div class="map-filter-paired">
        <MapFilterChips
          label="Location"
          value={location}
          options={[
            { value: 'all', label: 'Any' },
            { value: 'located', label: 'On map' },
            { value: 'unresolved', label: 'Unlocated' },
          ]}
          onchange={(value) => (location = value as typeof location)}
        />
        <MapFilterChips
          label="Photo"
          value={photo}
          options={[
            { value: 'all', label: 'Any' },
            { value: 'with', label: 'With photo' },
            { value: 'without', label: 'Without' },
          ]}
          onchange={(value) => (photo = value as typeof photo)}
        />
      </div>
      <div class="map-filter-chip-row">
        <span class="map-filter-chip-label">Show only</span>
        <div class="map-filter-chip-choices" role="group" aria-label="Contact requirements">
          <button
            type="button"
            class="map-filter-chip"
            aria-pressed={favorites}
            onclick={() => (favorites = !favorites)}>Favourites</button
          >
          <button
            type="button"
            class="map-filter-chip"
            aria-pressed={notes}
            onclick={() => (notes = !notes)}>With notes</button
          >
          <button
            type="button"
            class="map-filter-chip"
            aria-pressed={inView}
            onclick={() => (inView = !inView)}>Visible map area</button
          >
        </div>
      </div>
    {/if}
  </div>
</section>
