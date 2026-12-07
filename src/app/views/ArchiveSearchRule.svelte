<script lang="ts">
  import CustomSelect from '../../lib/CustomSelect.svelte';
  import { searchFields, searchOperators, type SearchRule } from '../../lib/archive-search';
  let {
    rule,
    index = 0,
    changes = false,
    disabled = false,
    onremove,
  }: { rule: SearchRule; index?: number; changes?: boolean; disabled?: boolean; onremove?: () => void } = $props();
  const flag = $derived(rule.field === 'photo' || rule.field === 'favourite');
</script>

<div class="archive-rule">
  <CustomSelect
    compact
    {disabled}
    ariaLabel={`Field for rule ${index + 1}`}
    bind:value={rule.field}
    options={searchFields.map(([value, label]) => ({ value, label }))}
    onchange={(field) => {
      if (field === 'photo' || field === 'favourite') {
        rule.operator = 'present';
        rule.value = '';
      }
    }}
  />
  <CustomSelect
    compact
    {disabled}
    ariaLabel={`Condition for rule ${index + 1}`}
    bind:value={rule.operator}
    options={searchOperators
      .filter(([value]) => !flag || value === 'present' || value === 'missing')
      .map(([value, label]) => ({ value, label }))}
  />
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
  {#if changes}
    <CustomSelect
      compact
      {disabled}
      ariaLabel={`Value side for rule ${index + 1}`}
      bind:value={rule.side}
      options={[
        { value: 'after', label: 'After' },
        { value: 'before', label: 'Before' },
        { value: 'either', label: 'Before or after' },
      ]}
    />
  {/if}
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
