<script lang="ts">
  let {
    checked = $bindable(false),
    disabled = false,
    label = '',
    id = '',
    showLabel = false,
    onchange,
  }: {
    checked?: boolean;
    disabled?: boolean;
    label?: string;
    id?: string;
    showLabel?: boolean;
    onchange?: (checked: boolean) => void;
  } = $props();

  function toggle() {
    if (disabled) return;
    checked = !checked;
    onchange?.(checked);
  }
</script>

<button
  type="button"
  role="switch"
  {id}
  aria-checked={checked}
  aria-label={label}
  class={showLabel ? 'map-check' : 'toggle-switch'}
  {disabled}
  onclick={toggle}
>
  {#if showLabel}<span>{label}</span>{/if}
  <span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>
</button>

<style>
  .toggle-switch {
    display: inline-flex;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
  }

  .toggle-track {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 44px;
    height: 24px;
    padding: 0;
    background-color: var(--google-surface-active);
    border: 2px solid var(--control-border);
    border-radius: 9999px;
    flex-shrink: 0;
    transition:
      background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1),
      border-color 0.2s cubic-bezier(0.4, 0, 0.2, 1);
    outline: none;
    user-select: none;
    -webkit-user-select: none;
  }

  button[aria-checked='true'] .toggle-track {
    background-color: var(--google-blue);
    border-color: var(--google-blue);
  }

  .toggle-switch:disabled {
    background: transparent;
    cursor: not-allowed;
  }

  button:disabled .toggle-track {
    opacity: 0.55;
  }

  .toggle-thumb {
    position: absolute;
    left: 2px;
    top: 2px;
    width: 16px;
    height: 16px;
    background-color: var(--google-text-secondary);
    border-radius: 50%;
    transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }

  button[aria-checked='true'] .toggle-thumb {
    background-color: var(--on-accent);
    transform: translateX(20px);
  }

  @media (prefers-reduced-motion: reduce) {
    .toggle-track,
    .toggle-thumb {
      transition: none;
    }
  }
</style>
