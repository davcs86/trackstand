<script lang="ts">
	import { summaryFigures } from './history.js';
	import type { Units } from './units.js';

	// A finished ride's figures, two to a row.
	let { summary, units }: { summary: Parameters<typeof summaryFigures>[0]; units: Units } = $props();
</script>

<dl class="grid grid-cols-2 gap-3">
	{#each summaryFigures(summary, units) as f (f.label)}
		<div class="grid content-start gap-1">
			<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{f.label}</dt>
			<dd class="tabular-nums">
				<span class="font-(--heading-weight)">{f.value}</span>
				{#if f.more}<span class="block text-(length:--font-size-secondary-sm) text-muted-foreground">{f.more}</span>{/if}
			</dd>
		</div>
	{/each}
</dl>
