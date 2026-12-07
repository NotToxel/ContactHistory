<script lang="ts">
  import { api } from '../../lib/ipc';
  import type { AppModel } from '../model.svelte';
  let { app }: { app: AppModel } = $props();

  let importing = $state(false);
  let importError = $state('');
  let imported = $state(false);

  async function importCredentials(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    importing = true;
    importError = '';
    imported = false;
    try {
      if (file.size > 64 * 1024) throw new Error('Unexpected file size');
      const credentials = JSON.parse(await file.text())?.installed;
      const clientId = credentials?.client_id;
      const clientSecret = credentials?.client_secret;
      if (
        typeof clientId !== 'string' ||
        !/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId.trim()) ||
        typeof clientSecret !== 'string' ||
        !clientSecret.trim()
      ) {
        throw new Error('Invalid desktop client');
      }
      app.clientId = clientId.trim();
      app.clientSecret = clientSecret.trim();
      imported = true;
    } catch {
      importError = 'Choose the JSON downloaded from Google for a Desktop app OAuth client, or enter both values below.';
    } finally {
      importing = false;
    }
  }

  async function openSetupPage(url: string) {
    try {
      await api.openExternalUrl(url);
    } catch {
      app.error = 'Could not open your browser. Open Google Cloud Console in your browser to continue setup.';
    }
  }
</script>

<div class="onboarding-screen">
  <div class="onboarding-card" class:onboarding-setup={!app.selected}>
    {#if app.selected && app.captures.length === 0}
      <!-- Case 1: Account connected, but no snapshots captured yet -->
      <div class="onboarding-avatar-circle">
        {#if app.accountProfile?.picture}
          <img
            src={app.accountProfile.picture}
            alt={app.accountProfile?.name || app.selected.email}
            class="onboarding-avatar-img"
            referrerpolicy="no-referrer"
            onerror={(e) => {
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
        {:else}
          <span
            class="material-symbols-outlined icon-filled"
            style="font-size: 32px; color: var(--google-blue);">person</span
          >
        {/if}
      </div>

      <div class="onboarding-account-badge">
        <span class="material-symbols-outlined" style="font-size: 16px; color: var(--success-text);"
          >check_circle</span
        >
        <span
          >{app.accountProfile?.name
            ? `${app.accountProfile.name} (${app.selected.email})`
            : app.selected.email}</span
        >
      </div>

      <h1 class="onboarding-title">Capture your first snapshot</h1>
      <p class="onboarding-desc">
        Your Google account is connected. Capture your first snapshot to begin archiving your
        contact history and tracking revisions over time.
      </p>

      <div class="onboarding-form">
        <button
          class="btn-primary"
          onclick={app.captureNow}
          disabled={app.busy}
          style="height: 48px; font-size: 15px; font-weight: 500; display: flex; align-items: center; justify-content: center; gap: 8px;"
        >
          <span class="material-symbols-outlined" class:spin={app.busy} style="font-size: 20px;">
            {app.busy ? 'sync' : 'photo_camera'}
          </span>
          <span>{app.busy ? 'Capturing snapshot...' : 'Capture contacts now'}</span>
        </button>

        <div class="onboarding-divider">or import existing data</div>

        <div class="onboarding-secondary-actions">
          <button
            class="btn-secondary"
            onclick={app.importCsv}
            disabled={app.busy}
            style="height: 40px; display: flex; align-items: center; justify-content: center; gap: 8px;"
          >
            <span class="material-symbols-outlined" style="font-size: 18px;">upload</span>
            <span>Import from CSV</span>
          </button>
          <button
            class="btn-secondary"
            onclick={app.restoreLocal}
            disabled={app.busy}
            style="height: 40px; display: flex; align-items: center; justify-content: center; gap: 8px;"
          >
            <span class="material-symbols-outlined" style="font-size: 18px;">unarchive</span>
            <span>Restore database backup</span>
          </button>
          <button
            class="btn-secondary"
            onclick={app.disconnectSelected}
            disabled={app.busy}
            style="height: 40px; color: var(--google-danger); border-color: transparent; display: flex; align-items: center; justify-content: center; gap: 8px;"
          >
            <span class="material-symbols-outlined" style="font-size: 18px;">logout</span>
            <span>Disconnect account</span>
          </button>
        </div>
      </div>
    {:else if !app.initializing}
      <!-- Case 2: No account connected (or explicitly adding another account) -->
      <div class="onboarding-icon-circle">
        <span class="material-symbols-outlined icon-filled" style="font-size: 32px;">contacts</span>
      </div>

      <h1 class="onboarding-title">Connect Google Contacts</h1>
      <p class="onboarding-desc">
        Give Contact History read-only access to capture a local archive of your contacts.
      </p>

      <aside class="onboarding-development">
        <span class="material-symbols-outlined" aria-hidden="true">info</span>
        <div>
          <strong>Contact History is still in development</strong>
          <p>For now, create and use your own Google OAuth credentials to connect your account.</p>
        </div>
      </aside>

      <details class="oauth-help-disclosure">
        <summary class="oauth-help-summary">
          <span class="material-symbols-outlined oauth-help-icon" aria-hidden="true">help_outline</span>
          <span>First-time setup guide</span>
          <span class="material-symbols-outlined oauth-help-chevron" aria-hidden="true">expand_more</span>
        </summary>
        <div class="oauth-help-content">
          <ol class="oauth-help-steps">
            <li>
              <strong>Create a Google Cloud project.</strong> Open
              <button type="button" class="inline-link-btn" onclick={() => openSetupPage('https://console.cloud.google.com/projectcreate')}>New project</button>,
              name it Contact History, then select it in the project picker. Use this same project for every step.
            </li>
            <li>
              <strong>Enable contacts access.</strong> Open the
              <button type="button" class="inline-link-btn" onclick={() => openSetupPage('https://console.cloud.google.com/apis/library/people.googleapis.com')}>People API</button>
              page and select <strong>Enable</strong>.
            </li>
            <li>
              <strong>Set up the consent screen.</strong> In
              <button type="button" class="inline-link-btn" onclick={() => openSetupPage('https://console.cloud.google.com/auth/branding')}>Google Auth Platform</button>,
              select <strong>Get started</strong>. Enter an app name and your email where prompted.
              Choose <strong>External</strong> for a personal Google account. Under <strong>Audience</strong>,
              add the Google account you want to connect under <strong>Test users</strong>.
              Under <strong>Data Access</strong>, add <code>openid</code>, <code>email</code> (shown as <code>userinfo.email</code>),
              and <code>https://www.googleapis.com/auth/contacts.readonly</code>.
            </li>
            <li>
              <strong>Create a desktop client.</strong> Open
              <button type="button" class="inline-link-btn" onclick={() => openSetupPage('https://console.cloud.google.com/auth/clients')}>Clients</button>,
              select <strong>Create client</strong>, then choose <strong>Desktop app</strong>.
              Give it a name, select <strong>Create</strong>, and download the JSON file.
            </li>
            <li>
              <strong>Connect your account.</strong> Import the JSON below or paste the client ID and
              secret. Select <strong>Connect Google</strong>, choose the account you added as a test
              user, and grant read-only Contacts access. Return here to capture your first snapshot.
            </li>
          </ol>
          <div class="oauth-help-note">
            If Google blocks sign-in, check the project and the email under <strong>Test users</strong>.
            While the project is in Testing, Google expires Contacts access after seven days.
            Reconnect in Contact History to resume captures.
          </div>
        </div>
      </details>

      <div class="onboarding-form">
        <div class="oauth-import">
          <label for="oauth-json">Import Google credentials JSON</label>
          <input id="oauth-json" type="file" accept=".json,application/json" onchange={importCredentials}
            disabled={app.busy || importing} aria-describedby="oauth-import-hint" />
          <p id="oauth-import-hint">Choose the file you downloaded from Google, or enter both values below.</p>
          {#if importError}
            <p class="oauth-import-error" role="alert">{importError}</p>
          {:else if imported}
            <p role="status">Credentials loaded. Select Connect Google to continue.</p>
          {/if}
        </div>
        <div>
          <label
            for="client-id"
            style="font-size: 12px; font-weight: 500; color: var(--google-text-secondary); display: block; margin-bottom: 6px;"
            >Client ID</label
          >
          <input
            id="client-id"
            type="text"
            spellcheck={false}
            disabled={importing || app.busy}
            bind:value={app.clientId}
            placeholder="apps.googleusercontent.com"
            style="width: 100%; height: 42px; padding: 0 14px; border: 1px solid var(--google-border); border-radius: 8px; font-family: inherit; font-size: 14px;"
          />
        </div>
        <div>
          <label
            for="client-secret"
            style="font-size: 12px; font-weight: 500; color: var(--google-text-secondary); display: block; margin-bottom: 6px;"
            >Client Secret</label
          >
          <input
            id="client-secret"
            type="password"
            autocomplete="off"
            disabled={importing || app.busy}
            bind:value={app.clientSecret}
            placeholder="Client secret"
            style="width: 100%; height: 42px; padding: 0 14px; border: 1px solid var(--google-border); border-radius: 8px; font-family: inherit; font-size: 14px;"
          />
        </div>
        <button
          class="btn-primary"
          onclick={app.connectNewAccount}
          disabled={app.busy || importing || !app.clientId.trim() || !app.clientSecret.trim()}
          style="height: 48px; font-size: 15px; font-weight: 500; margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 8px;"
        >
          <span class="material-symbols-outlined" class:spin={app.busy} style="font-size: 20px;">
            {app.busy ? 'sync' : 'login'}
          </span>
          <span>{app.busy ? 'Connecting to Google...' : 'Connect Google'}</span>
        </button>

        <div class="onboarding-divider">or restore an archive</div>

        <div class="onboarding-secondary-actions">
          <button
            class="btn-secondary"
            onclick={app.restoreLocal}
            disabled={app.busy}
            style="height: 40px; display: flex; align-items: center; justify-content: center; gap: 8px;"
          >
            <span class="material-symbols-outlined" style="font-size: 18px;">unarchive</span>
            <span>Restore from backup archive</span>
          </button>
          {#if app.hasData}
            <button
              class="btn-secondary"
              onclick={() => app.navigate('contacts')}
              style="height: 40px; margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 8px;"
            >
              <span class="material-symbols-outlined" style="font-size: 18px;">arrow_back</span>
              <span>Back to contacts</span>
            </button>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>
