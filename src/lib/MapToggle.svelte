<script lang="ts">
  import ToggleSwitch from './ToggleSwitch.svelte';
  let {
    label,
    checked = $bindable(false),
    disabled = false,
    onchange = () => {},
  }: { label: string; checked?: boolean; disabled?: boolean; onchange?: () => void } = $props();
</script>

<ToggleSwitch {label} bind:checked {disabled} {onchange} showLabel />
