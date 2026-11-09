<script lang="ts">
  import { pageRange } from '../pagination';
  let { total, page = $bindable(0) }: { total: number; page?: number } = $props();
  const range = $derived(pageRange(total, page));
</script>

{#if total > 50}
  <nav class="changes-pagination" aria-label="Change pages">
    <span aria-live="polite">{range.start + 1}–{range.end} of {total} changes</span>
    <button
      type="button"
      class="compare-quick-btn"
      disabled={range.page === 0}
      onclick={() => (page = range.page - 1)}>Previous changes</button
    >
    <button
      type="button"
      class="compare-quick-btn"
      disabled={range.page + 1 === range.pages}
      onclick={() => (page = range.page + 1)}>Next changes</button
    >
  </nav>
{/if}

<style>
  .changes-pagination {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    margin: 16px 0;
    color: var(--google-text-secondary);
  }
</style>
