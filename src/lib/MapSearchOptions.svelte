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
    selectedGroups = $bindable<string[]>([]),
    excludedGroups = $bindable<string[]>([]),
    ungrouped = $bindable(false),
    labelMatch = $bindable('any'),
    types,
    groups,
  }: {
    scope?: NonNullable<MapFilters['searchScope']>;
    match?: NonNullable<MapFilters['searchMatch']>;
    addressType?: string;
    location?: NonNullable<MapFilters['location']>;
    photo?: NonNullable<MapFilters['photo']>;
    favorites?: boolean;
    notes?: boolean;
    inView?: boolean;
    selectedGroups?: string[];
    excludedGroups?: string[];
    ungrouped?: boolean;
    labelMatch?: 'any' | 'all';
    types: string[];
    groups: { resource_name: string; name: string }[];
  } = $props();
  let open = $state(false);
  let category = $state('text');
  let labelMode = $state('include');
  let labelQuery = $state('');
  let page = $state(0);
  let trigger: HTMLButtonElement;
  let panel: HTMLElement;
  const id = $props.id();
  const categories = [
    { value: 'text', label: 'Text' },
    { value: 'contacts', label: 'Contacts' },
    { value: 'labels', label: 'Labels' },
  ];
  const labels = $derived(
    groups.filter((group) =>
      group.name.toLocaleLowerCase().includes(labelQuery.trim().toLocaleLowerCase()),
    ),
  );
  const lastPage = $derived(Math.max(0, Math.ceil(labels.length / 6) - 1));
  const currentPage = $derived(Math.min(page, lastPage));
  const shown = $derived(labels.slice(currentPage * 6, currentPage * 6 + 6));
  function toggleLabel(id: string) {
    const included = selectedGroups.includes(id),
      excluded = excludedGroups.includes(id);
    selectedGroups = selectedGroups.filter((group) => group !== id);
    excludedGroups = excludedGroups.filter((group) => group !== id);
    if (labelMode === 'include' && !included) selectedGroups = [...selectedGroups, id];
    if (labelMode === 'exclude' && !excluded) excludedGroups = [...excludedGroups, id];
    ungrouped = false;
  }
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
                  ? 2
                  : (index + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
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
    {:else if category === 'contacts'}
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
    {:else}
      <div class="map-filter-paired">
        <MapFilterChips
          label="Action"
          value={labelMode}
          options={[
            { value: 'include', label: 'Include' },
            { value: 'exclude', label: 'Exclude' },
          ]}
          onchange={(value) => (labelMode = value)}
        />
        <MapFilterChips
          label="Match"
          value={labelMatch}
          options={[
            { value: 'any', label: 'Any label' },
            { value: 'all', label: 'All labels' },
          ]}
          onchange={(value) => (labelMatch = value as typeof labelMatch)}
        />
      </div>
      <div class="map-filter-label-tools">
        <input
          class="map-label-search"
          aria-label="Find labels in search filters"
          placeholder="Find a label"
          bind:value={labelQuery}
          oninput={() => (page = 0)}
        />
        <button
          type="button"
          class="map-filter-chip"
          aria-pressed={ungrouped}
          onclick={() => {
            ungrouped = !ungrouped;
            selectedGroups = [];
            excludedGroups = [];
          }}>Without labels</button
        >
        {#if labels.length > 6}<div class="map-filter-label-pages" aria-label="Label pages">
            <button
              type="button"
              class="map-search-icon-button"
              aria-label="Previous labels"
              disabled={currentPage === 0}
              onclick={() => (page = currentPage - 1)}
              ><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span
              ></button
            >
            <span>{currentPage + 1} / {lastPage + 1}</span>
            <button
              type="button"
              class="map-search-icon-button"
              aria-label="Next labels"
              disabled={currentPage === lastPage}
              onclick={() => (page = currentPage + 1)}
              ><span class="material-symbols-outlined" aria-hidden="true">chevron_right</span
              ></button
            >
          </div>{/if}
      </div>
      <div
        class="map-filter-chip-choices map-filter-label-choices"
        role="group"
        aria-label={`${labelMode === 'include' ? 'Include' : 'Exclude'} labels`}
      >
        {#each shown as group (group.resource_name)}
          <button
            type="button"
            class="map-filter-chip"
            class:excluded={excludedGroups.includes(group.resource_name)}
            title={group.name}
            aria-label={`${labelMode === 'include' ? 'Include' : 'Exclude'} label ${group.name}`}
            aria-pressed={labelMode === 'include'
              ? selectedGroups.includes(group.resource_name)
              : excludedGroups.includes(group.resource_name)}
            onclick={() => toggleLabel(group.resource_name)}
          >
            {#if selectedGroups.includes(group.resource_name) || excludedGroups.includes(group.resource_name)}<span
                class="material-symbols-outlined"
                aria-hidden="true"
                >{excludedGroups.includes(group.resource_name)
                  ? 'remove_circle_outline'
                  : 'check'}</span
              >{/if}<span>{group.name}</span>
          </button>
        {:else}<span class="map-filter-empty"
            >{groups.length ? 'No matching labels.' : 'No labels in this snapshot.'}</span
          >{/each}
      </div>
    {/if}
  </div>
</section>
