<script lang="ts">
  import { onMount } from 'svelte';
  import { mapPalette } from './contact-map';
  let {
    label,
    value,
    automatic,
    onchange,
  }: { label: string; value: string; automatic: string; onchange: (value: string | null) => void } =
    $props();
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement;
  let hex = $state('');
  const id = $props.id();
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
  function show() {
    hex = value;
    menu.showPopover();
    const rect = trigger.getBoundingClientRect();
    menu.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - menu.offsetWidth - 12))}px`;
    menu.style.top = `${rect.bottom + menu.offsetHeight + 8 < innerHeight ? rect.bottom + 6 : Math.max(12, rect.top - menu.offsetHeight - 6)}px`;
  }
  function choose(colour: string | null) {
    onchange(colour);
    menu.hidePopover();
    trigger.focus();
  }
</script>

<button
  bind:this={trigger}
  class="map-colour-trigger"
  type="button"
  aria-label={`${label} marker colour`}
  title={`Change ${label} colour`}
  aria-haspopup="dialog"
  aria-controls={id}
  onclick={show}
>
  <span style={`--label-color:${value}`} class="map-colour-dot"></span>
</button>
<div
  bind:this={menu}
  {id}
  popover="auto"
  role="dialog"
  aria-label={`${label} colour palette`}
  class="map-colour-menu"
>
  <strong>{label} colour</strong>
  <button class="map-auto-colour" onclick={() => choose(null)}
    ><span class="map-colour-dot" style={`--label-color:${automatic}`}></span>Automatic colour<span
      class="material-symbols-outlined"
      aria-hidden="true">auto_awesome</span
    ></button
  >
  <div class="map-colour-palette" aria-label="Colour choices">
    {#each mapPalette as colour}
      <button
        style={`--label-color:${colour}`}
        aria-label={`Use ${colour}`}
        aria-pressed={value.toLowerCase() === colour.toLowerCase()}
        onclick={() => choose(colour)}
        ><span class="material-symbols-outlined" aria-hidden="true"
          >{value.toLowerCase() === colour.toLowerCase() ? 'check' : ''}</span
        ></button
      >
    {/each}
  </div>
  <form
    onsubmit={(event) => {
      event.preventDefault();
      if (/^#[0-9a-f]{6}$/i.test(hex)) choose(hex);
    }}
  >
    <label
      >Custom hex<input
        aria-label={`${label} custom hex colour`}
        bind:value={hex}
        maxlength="7"
        spellcheck="false"
      /></label
    >
    <button type="submit" class="secondary-btn" disabled={!/^#[0-9a-f]{6}$/i.test(hex)}
      >Apply</button
    >
  </form>
</div>
