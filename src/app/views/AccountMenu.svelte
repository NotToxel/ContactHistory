<script lang="ts">
  import type { AppModel } from '../model.svelte';
  let { app }: { app: AppModel } = $props();

  function closeAccountMenu(restoreFocus = false) {
    app.showAccountMenu = false;
    if (restoreFocus) document.getElementById('account-menu-trigger')?.focus();
  }

  function focusAccountMenu(node: HTMLElement) {
    queueMicrotask(() => {
      if (node.isConnected) {
        (
          node.querySelector<HTMLElement>('.account-menu-item.selected') ??
          node.querySelector<HTMLElement>('[role="menuitem"]')
        )?.focus();
      }
    });
  }

  function handleKeys(event: KeyboardEvent) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeAccountMenu(true);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [
      ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ),
    ];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (current + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  }
</script>

{#if app.showAccountMenu}
  <div
    class="menu-scrim"
    style="position: fixed; inset: 0; z-index: 101; background: transparent;"
    onclick={() => closeAccountMenu(true)}
    role="presentation"
    tabindex="-1"
  ></div>
  <div
    id="account-menu"
    class="popover account-menu"
    use:focusAccountMenu
    role="menu"
    aria-label="Google accounts"
    tabindex="-1"
    onkeydown={handleKeys}
  >
    <div class="account-menu-heading">Google accounts</div>
    {#each app.accounts as acc}
      <button
        type="button"
        class="account-menu-item"
        class:selected={app.selected?.id === acc.id}
        role="menuitem"
        tabindex="-1"
        onclick={() => {
          app.selectAccount(acc);
          closeAccountMenu(true);
        }}
        title={acc.email}
      >
        <div class="account-menu-avatar">
          {#if app.selected?.id === acc.id && app.accountProfile?.picture}
            <img
              src={app.accountProfile.picture}
              alt=""
              referrerpolicy="no-referrer"
              onerror={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
          {:else}
            <span>{app.getInitials(acc.email)}</span>
          {/if}
        </div>
        <div class="account-menu-copy">
          <strong
            >{app.selected?.id === acc.id && app.accountProfile?.name
              ? app.accountProfile.name
              : acc.email}</strong
          >
          <small>{acc.email}</small>
        </div>
        {#if app.selected?.id === acc.id}
          <span class="material-symbols-outlined account-check" aria-label="Active account"
            >check</span
          >
        {/if}
      </button>
    {/each}
    <div class="menu-divider"></div>
    <button
      type="button"
      class="account-menu-action"
      role="menuitem"
      tabindex="-1"
      onclick={() => {
        closeAccountMenu();
        app.navigate('onboarding');
      }}
    >
      <span class="material-symbols-outlined">person_add</span>
      <span>Add another Google account</span>
    </button>
    <button
      type="button"
      class="account-menu-action"
      role="menuitem"
      tabindex="-1"
      onclick={() => {
        closeAccountMenu(true);
        app.showSettingsModal = true;
      }}
    >
      <span class="material-symbols-outlined">settings</span>
      <span>Settings & preferences</span>
    </button>
  </div>
{/if}
