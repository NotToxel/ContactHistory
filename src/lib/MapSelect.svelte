<script lang="ts">
  import { onMount } from 'svelte';
  let {
    label,
    value = $bindable<string | number>(''),
    options,
    disabled = false,
    onchange = () => {},
  }: {
    label: string;
    value?: string | number;
    options: { value: string | number; label: string; disabled?: boolean }[];
    disabled?: boolean;
    onchange?: (value: string | number) => void;
  } = $props();
  const id = $props.id();
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement;
  let open = $state(false);
  let focused = $state(0);
  const selected = $derived(options.find((option) => option.value === value));
  onMount(() => {
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      if (menu.matches(':popover-open')) menu.hidePopover();
    };
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  });
  function position() {
    const rect = trigger.getBoundingClientRect();
    menu.style.minWidth = `${Math.max(160, rect.width)}px`;
    menu.style.maxWidth = `${Math.min(360, window.innerWidth - 24)}px`;
    menu.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 12))}px`;
    menu.style.top = `${rect.bottom + menu.offsetHeight + 8 < window.innerHeight ? rect.bottom + 6 : Math.max(12, rect.top - menu.offsetHeight - 6)}px`;
  }
  function show() {
    focused = Math.max(
      0,
      options.findIndex((option) => option.value === value),
    );
    menu.showPopover();
    position();
    open = true;
  }
  function choose(index: number) {
    if (!options[index] || options[index].disabled) return;
    value = options[index].value;
    onchange(value);
    menu.hidePopover();
    trigger.focus();
  }
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      menu.hidePopover();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (!open) {
        show();
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        choose(focused);
        return;
      }
      const direction = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1;
      let next =
        event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : focused + direction;
      while (next >= 0 && next < options.length && options[next].disabled) next += direction;
      if (next >= 0 && next < options.length) focused = next;
      menu
        .querySelectorAll<HTMLElement>('[role="option"]')
        [focused]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key.length === 1) {
      const match = options.findIndex(
        (option) =>
          !option.disabled &&
          option.label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()),
      );
      if (match >= 0) {
        if (!open) show();
        focused = match;
      }
    }
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class="map-select-trigger"
  role="combobox"
  aria-label={label}
  aria-haspopup="listbox"
  aria-expanded={open}
  aria-controls={id}
  aria-activedescendant={open ? `${id}-${focused}` : undefined}
  {disabled}
  onclick={() => (open ? menu.hidePopover() : show())}
  onkeydown={keydown}
>
  <span>{selected?.label ?? label}</span><span class="material-symbols-outlined" aria-hidden="true"
    >expand_more</span
  >
</button>
<div
  bind:this={menu}
  {id}
  popover="auto"
  class="map-select-menu"
  role="listbox"
  aria-label={label}
  ontoggle={(event) => {
    open = event.newState === 'open';
  }}
>
  {#each options as option, index}
    <button
      type="button"
      id={`${id}-${index}`}
      role="option"
      data-value={String(option.value)}
      aria-selected={option.value === value}
      disabled={option.disabled}
      tabindex="-1"
      class:focused={focused === index}
      onpointermove={() => {
        focused = index;
      }}
      onclick={() => choose(index)}
    >
      <span>{option.label}</span><span class="material-symbols-outlined" aria-hidden="true"
        >{option.value === value ? 'check' : ''}</span
      >
    </button>
  {/each}
</div>
