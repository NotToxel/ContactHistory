<script lang="ts">
  let {
    label,
    hidden,
    canCentre,
    onlist,
    oncentre,
    onshow,
    onhide,
    onclear,
  }: {
    label: string;
    hidden: boolean;
    canCentre: boolean;
    onlist: () => void;
    oncentre: () => void;
    onshow: () => void;
    onhide: () => void;
    onclear: () => void;
  } = $props();
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement;
  const id = $props.id();
  function show() {
    menu.showPopover();
    const rect = trigger.getBoundingClientRect();
    menu.style.left = `${Math.max(12, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 12))}px`;
    menu.style.top = `${rect.bottom + menu.offsetHeight < innerHeight - 12 ? rect.bottom + 5 : Math.max(12, rect.top - menu.offsetHeight - 5)}px`;
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }
  function run(action: () => void) {
    action();
    menu.hidePopover();
    trigger.focus();
  }
</script>

<button
  bind:this={trigger}
  class="map-label-menu-trigger"
  aria-label={`${label} actions`}
  aria-haspopup="menu"
  aria-controls={id}
  onclick={show}
  ><span class="material-symbols-outlined" aria-hidden="true">more_horiz</span></button
>
<div
  bind:this={menu}
  {id}
  popover="auto"
  class="map-label-action-menu"
  role="menu"
  tabindex="-1"
  aria-label={`${label} actions`}
  onkeydown={(event) => {
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (event.key === 'Escape') {
      menu.hidePopover();
      trigger.focus();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[
        (buttons.indexOf(document.activeElement as HTMLButtonElement) +
          (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) %
          buttons.length
      ]?.focus();
    }
  }}
>
  <button role="menuitem" onclick={() => run(onlist)}
    ><span class="material-symbols-outlined" aria-hidden="true">list</span>View contacts in list</button
  >
  <button role="menuitem" disabled={!canCentre} onclick={() => run(oncentre)}
    ><span class="material-symbols-outlined" aria-hidden="true">center_focus_strong</span>Centre map
    on label</button
  >
  <button role="menuitem" onclick={() => run(onshow)}
    ><span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>Show this label
    alone</button
  >
  <button role="menuitem" onclick={() => run(onhide)}
    ><span class="material-symbols-outlined" aria-hidden="true"
      >{hidden ? 'visibility' : 'visibility_off'}</span
    >{hidden ? 'Stop hiding this label' : 'Hide contacts with this label'}</button
  >
  <button role="menuitem" onclick={() => run(onclear)}
    ><span class="material-symbols-outlined" aria-hidden="true">filter_alt_off</span>Clear this
    label rule</button
  >
</div>
