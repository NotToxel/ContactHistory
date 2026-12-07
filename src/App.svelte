<script lang="ts">
  import LoadingSkeleton from './lib/LoadingSkeleton.svelte';
  import PrintDialog from './app/views/PrintDialog.svelte';
  import PhotoGalleryDialog from './app/views/PhotoGalleryDialog.svelte';
  import PhotoExportDialog from './app/views/PhotoExportDialog.svelte';
  import RawDataDialog from './app/views/RawDataDialog.svelte';
  import ResetArchiveDialog from './app/views/ResetArchiveDialog.svelte';
  import DeleteSnapshotDialog from './app/views/DeleteSnapshotDialog.svelte';
  import SettingsDialog from './app/views/SettingsDialog.svelte';
  import ColumnSettings from './app/views/ColumnSettings.svelte';
  import AccountMenu from './app/views/AccountMenu.svelte';
  import OnboardingView from './app/views/OnboardingView.svelte';
  import ContactsView from './app/views/ContactsView.svelte';
  import ArchiveSearchView from './app/views/ArchiveSearchView.svelte';
  import ChangesView from './app/views/ChangesView.svelte';
  import ContactDetail from './app/views/ContactDetail.svelte';
  import Sidebar from './app/views/Sidebar.svelte';
  import TopBar from './app/views/TopBar.svelte';
  import ContactPrint from './lib/ContactPrint.svelte';
  import ContextMenu from './lib/ContextMenu.svelte';
  import { AppModel } from './app/model.svelte';
  const app = new AppModel();
</script>

<div class="app-container">
  <!-- Native Custom Frameless Topbar -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <TopBar {app} />

  <!-- Account Popover Menu -->
  <AccountMenu {app} />

  {#if app.error}
    <div class="error-banner" role="alert">
      <div class="banner-content">
        <span class="material-symbols-outlined" aria-hidden="true">error</span>
        <span class="error-banner-message">{app.error.replace('GOOGLE_REAUTH_REQUIRED: ', '')}</span
        >
      </div>
      <div class="error-banner-actions">
        {#if app.selected && app.error.includes('GOOGLE_REAUTH_REQUIRED:')}
          <button class="banner-cancel-btn" disabled={app.busy} onclick={app.reconnectSelected}>
            Reconnect Google
          </button>
        {:else if app.selected && app.error.startsWith('Capture failed.')}
          <button class="banner-cancel-btn" disabled={app.busy} onclick={app.captureNow}
            >Try again</button
          >
        {/if}
        <button
          class="toast-close-btn"
          aria-label="Dismiss error"
          onclick={() => {
            app.error = '';
          }}
        >
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
    </div>
  {/if}

  <!-- Capture in Progress Banner with Cancel -->
  {#if app.captureProgress}
    <div class="capture-banner">
      <div class="banner-content">
        <span class="material-symbols-outlined" style="font-size: 18px;">sync</span>
        <span>{app.captureProgress.message}</span>
        {#if app.captureProgress.percent !== undefined && app.captureProgress.percent !== null}
          <div class="banner-progress-bar">
            <div class="banner-progress-fill" style="width: {app.captureProgress.percent}%"></div>
          </div>
          <span>{app.captureProgress.percent}%</span>
        {/if}
      </div>
      {#if app.captureProgress.percent !== undefined}
        <button class="banner-cancel-btn" onclick={app.cancelCapture}>Cancel</button>
      {/if}
    </div>
  {/if}

  <!-- Toast Notification Banner -->
  {#if app.toastMessage}
    <div class="toast-banner">
      <div class="toast-content">
        <span class="material-symbols-outlined toast-icon">info</span>
        <span>{app.toastMessage}</span>
      </div>
      <button
        class="toast-close-btn"
        onclick={() => {
          app.toastMessage = '';
        }}
        aria-label="Dismiss notification"
      >
        <span class="material-symbols-outlined" style="font-size: 18px;">close</span>
      </button>
    </div>
  {/if}

  <!-- Body Content -->
  {#if app.backupBusy && app.backupProgress}
    <div class="backup-banner" role="status" aria-live="polite">
      <span class="material-symbols-outlined spin" aria-hidden="true">sync</span>
      <span>{app.backupProgress}</span>
    </div>
  {:else if app.backupResult}
    <div class="backup-banner backup-complete" role="status" aria-live="polite">
      <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <div class="backup-result-copy">
        <strong>Backup complete for {app.backupResult.email}</strong>
        <span class="backup-result-path" title={app.backupResult.path}>{app.backupResult.path}</span
        >
      </div>
      <button class="btn-secondary" onclick={app.openBackupFolder}>Open backup folder</button>
      <button
        class="icon-btn"
        aria-label="Dismiss backup confirmation"
        onclick={() => (app.backupResult = null)}
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </div>
  {/if}

  <div class="content-body">
    {#if app.initializing}
      <div class="initial-loading-container">
        <div class="initial-loading-sidebar">
          <LoadingSkeleton variant="labels" label="Loading labels" rows={7} />
        </div>
        <div class="initial-loading-contacts">
          <LoadingSkeleton variant="contacts" label="Loading contacts" rows={8} />
        </div>
      </div>
    {:else if app.hasData && app.pageView !== 'onboarding'}
      <!-- Google Contacts Sidebar -->
      <Sidebar {app} />

      <!-- Main View Workspace -->
      <main class="main-area">
        {#if app.pageView === 'contacts'}
          {#if app.detail}
            <ContactDetail {app} />
          {:else}<ContactsView {app} />{/if}
        {:else if app.pageView === 'changes'}<ChangesView {app} />
        {:else if app.pageView === 'search'}<ArchiveSearchView {app} />
        {:else if app.pageView === 'map'}
          {#await import('./app/views/ContactMapView.svelte')}
            <LoadingSkeleton variant="map" label="Opening the map…" />
          {:then { default: ContactMapView }}
            <ContactMapView {app} />
          {:catch}
            <p role="alert" style="padding: 24px;">Could not open the map. Return to Contacts and try again.</p>
          {/await}
        {/if}
      </main>
    {:else}
      <!-- Simple Onboarding Screen -->
      <OnboardingView {app} />
    {/if}
  </div>

  <!-- Column Customizer Modal (Google Contacts Style) -->
  <ColumnSettings {app} />

  <!-- Settings keeps personal preferences, capture schedules, account controls, and About together. -->
  <SettingsDialog {app} />
  <DeleteSnapshotDialog {app} />
  <ResetArchiveDialog {app} />
  <!-- Contact Raw Data Modal -->
  <RawDataDialog {app} />

  <!-- Export Contact Photos Modal -->
  <PhotoExportDialog {app} />

  <!-- Photos Modal (Google Contacts Authentic Style) -->
  <PhotoGalleryDialog {app} />

  <!-- Floating Material Design Tooltip (Rendered at root, never clipped or hidden) -->
  {#if app.activeFloatingTooltip}
    <div
      class="floating-global-tooltip pos-{app.activeFloatingTooltip.pos}"
      style="left: {app.activeFloatingTooltip.x}px; top: {app.activeFloatingTooltip.y}px;"
      role="tooltip"
    >
      {app.activeFloatingTooltip.text}
    </div>
  {/if}

  <!-- Global Custom Desktop Context Menu -->
  <ContextMenu />
</div>

<ContactPrint contacts={app.printContacts} />
<PrintDialog {app} />
