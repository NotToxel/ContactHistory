<script lang="ts">
  let {
    label,
    value,
    options,
    onchange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onchange: (value: string) => void;
  } = $props();
</script>

<div class="map-filter-chip-row">
  <span class="map-filter-chip-label">{label}</span>
  <div class="map-filter-chip-choices" role="group" aria-label={label} data-filter-group={label}>
    {#each options as option}
      <button
        type="button"
        class="map-filter-chip"
        data-value={option.value}
        aria-pressed={value === option.value}
        onclick={() => onchange(option.value)}>{option.label}</button
      >
    {/each}
  </div>
</div>
