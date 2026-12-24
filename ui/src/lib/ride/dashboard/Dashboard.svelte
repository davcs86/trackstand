<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { Button } from '@hom3lab/tenant-kit-ui';
	import type { Layout } from '../../gen/trackstand/v1/profile_pb.js';
	import Tiles from './Tiles.svelte';
	import type { TileContext } from './tiles.js';

	// The ride dashboard (design § 8): the rider's pages of tiles. A swipe or the page buttons change the page; nothing
	// is reached by a swipe alone. fill: it takes the height it is given, but never less than one row of tiles.
	let {
		layout,
		context,
		index = $bindable(0),
		fill = false
	}: { layout: Layout; context: TileContext; index?: number; fill?: boolean } = $props();

	const SWIPE_PX = 60;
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

<section
	aria-label="Dashboard"
	class={fill
		? `flex flex-1 flex-col gap-[8px] ${count > 1 ? 'min-h-[calc(5.5rem+var(--control-height)+8px)]' : 'min-h-22'}`
		: 'grid gap-2'}
>
	{#if fill}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (a part that scrolls is reached with the keyboard) -->
		<div class="grid min-h-0 flex-1 overflow-y-auto [container-type:size]" tabindex="0">{@render page()}</div>
	{:else}
		{@render page()}
	{/if}
	{#if count > 1}
		<div class="flex items-center justify-between gap-2">
			<Button variant="outline" size="icon" class="min-w-11 shrink" aria-label="Previous page" disabled={current === 0} onclick={() => go(current - 1)}>
				<ChevronLeft aria-hidden="true" />
			</Button>
			<p aria-live="polite" class="whitespace-nowrap tabular-nums"><span class="sr-only">Page </span>{current + 1} of {count}</p>
			<Button variant="outline" size="icon" class="min-w-11 shrink" aria-label="Next page" disabled={current === count - 1} onclick={() => go(current + 1)}>
				<ChevronRight aria-hidden="true" />
			</Button>
		</div>
	{/if}
</section>

{#snippet page()}
	<Tiles
		{tiles}
		{context}
		{fill}
		class="touch-pan-y"
		onpointerdown={down}
		onpointerup={up}
		onpointercancel={() => (from = undefined)}
	/>
{/snippet}
