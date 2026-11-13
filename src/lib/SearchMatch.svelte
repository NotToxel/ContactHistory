<script lang="ts">
  let { text, terms = [] }: { text: string; terms?: string[] } = $props();
  const parts = $derived.by(() => {
    const needles = terms
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 24);
    if (!needles.length) return [{ text, match: false }];
    const lower = text.toLowerCase();
    const out: { text: string; match: boolean }[] = [];
    let start = 0;
    while (start < text.length) {
      let index = -1,
        length = 0;
      for (const needle of needles) {
        const at = lower.indexOf(needle, start);
        if (at >= 0 && (index < 0 || at < index || (at === index && needle.length > length))) {
          index = at;
          length = needle.length;
        }
      }
      if (index < 0) {
        out.push({ text: text.slice(start), match: false });
        break;
      }
      if (index > start) out.push({ text: text.slice(start, index), match: false });
      out.push({ text: text.slice(index, index + length), match: true });
      start = index + length;
    }
    return out;
  });
</script>

{#each parts as part}{#if part.match}<mark class="archive-match">{part.text}</mark
    >{:else}{part.text}{/if}{/each}
