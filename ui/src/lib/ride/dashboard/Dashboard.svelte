<script lang="ts">
	import { Button } from '@hom3lab/tenant-kit-ui';
	import type { Layout } from '../../gen/trackstand/v1/profile_pb.js';
	import Tiles from './Tiles.svelte';
	import type { TileContext } from './tiles.js';

	// The ride dashboard (design § 8): the rider's pages of tiles, 2 columns upright and 4 sideways. A swipe or the
	// page buttons change the page; nothing is reached by a swipe alone.
	let { layout, context }: { layout: Layout; context: TileContext } = $props();

	const SWIPE_PX = 60;
	let index = $state(0);
	const count = $derived(Math.max(1, layout.pages.length));
	const current = $derived(Math.min(index, count - 1));
	const tiles = $derived(layout.pages[current]?.tiles ?? []);

	const go = (to: number) => (index = Math.max(0, Math.min(count - 1, to)));

	let from: { x: number; y: number } | undefined;
	function down(e: PointerEvent) {
		from = { x: e.clientX, y: e.clientY };
	}
	function up(e: PointerEvent) {
		if (!from) return;
		const dx = e.clientX - from.x;
		const dy = e.clientY - from.y;
		from = undefined;
		if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(current + (dx < 0 ? 1 : -1));
	}
</script>

<section aria-label="Dashboard" class="grid gap-2">
	<Tiles
		{tiles}
		{context}
		class="touch-pan-y landscape:grid-cols-4"
		onpointerdown={down}
		onpointerup={up}
		onpointercancel={() => (from = undefined)}
	/>
	{#if count > 1}
		<div class="flex items-center justify-between gap-2">
			<Button variant="outline" size="icon" aria-label="Previous page" disabled={current === 0} onclick={() => go(current - 1)}>
				{@render chevron('M10 4l-4 4 4 4')}
			</Button>
			<p aria-live="polite" class="whitespace-nowrap tabular-nums"><span class="sr-only">Page </span>{current + 1} of {count}</p>
			<Button variant="outline" size="icon" aria-label="Next page" disabled={current === count - 1} onclick={() => go(current + 1)}>
				{@render chevron('M6 4l4 4-4 4')}
			</Button>
		</div>
	{/if}
</section>

{#snippet chevron(d: string)}
	<svg aria-hidden="true" viewBox="0 0 16 16" class="fill-none stroke-current" stroke-width="2"><path {d} /></svg>
{/snippet}
