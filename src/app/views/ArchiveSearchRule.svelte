<script lang="ts">
  import { searchFields, searchOperators, type SearchRule } from '../../lib/archive-search';
  let {
    rule,
    index = 0,
    changes = false,
    onremove,
  }: { rule: SearchRule; index?: number; changes?: boolean; onremove?: () => void } = $props();
  const flag = $derived(rule.field === 'photo' || rule.field === 'favourite');
</script>

<div class="archive-rule">
  <select
    aria-label={`Field for rule ${index + 1}`}
    bind:value={rule.field}
    onchange={() => {
      if (rule.field === 'photo' || rule.field === 'favourite') {
        rule.operator = 'present';
        rule.value = '';
      }
    }}
  >
    {#each searchFields as [value, label]}<option {value}>{label}</option>{/each}
  </select>
  <select aria-label={`Condition for rule ${index + 1}`} bind:value={rule.operator}>
    {#each searchOperators.filter(([value]) => !flag || value === 'present' || value === 'missing') as [value, label]}<option
        {value}>{label}</option
      >{/each}
  </select>
  {#if !['present', 'missing'].includes(rule.operator)}
    <input
      aria-label={`Value for rule ${index + 1}`}
      bind:value={rule.value}
      placeholder={rule.field === 'birthday' ? 'YYYY-MM-DD or --MM-DD' : 'Enter a value'}
      maxlength="500"
    />
  {:else}<span class="archive-rule-note"
      >{rule.operator === 'missing' ? 'No value recorded' : 'Has a recorded value'}</span
    >{/if}
  {#if changes}<select aria-label={`Value side for rule ${index + 1}`} bind:value={rule.side}
      ><option value="after">After</option><option value="before">Before</option><option
        value="either">Before or after</option
      ></select
    >{/if}
  {#if onremove}<button
      type="button"
      class="icon-btn"
      aria-label={`Remove rule ${index + 1}`}
      onclick={onremove}><span class="material-symbols-outlined">close</span></button
    >{/if}
  {#if rule.field === 'custom'}<input
      class="archive-custom-key"
      aria-label={`Custom field name for rule ${index + 1}`}
      bind:value={rule.custom_key}
      placeholder="Custom field name (optional)"
      maxlength="200"
    />{/if}
</div>
