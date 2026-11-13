<script lang="ts">
  let {
    label,
    checked = $bindable(false),
    disabled = false,
    onchange = () => {},
  }: { label: string; checked?: boolean; disabled?: boolean; onchange?: () => void } = $props();
</script>

<button
  type="button"
  class="map-check"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  onclick={() => {
    checked = !checked;
    onchange();
  }}
>
  <span>{label}</span><span class="map-toggle-track" aria-hidden="true"><span></span></span>
</button>
