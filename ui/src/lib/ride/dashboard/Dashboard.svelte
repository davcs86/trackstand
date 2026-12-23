<script lang="ts">
	import { Button } from '@hom3lab/tenant-kit-ui';
	import TrackLine from '../../components/TrackLine.svelte';
	import { TileSize, type Layout } from '../../gen/trackstand/v1/profile_pb.js';
	import { DASH, tileName, tileShown, type TileContext } from './tiles.js';

	// The ride dashboard (design § 8): the rider's pages of tiles, 2 columns upright and 4 sideways. A swipe or the
	// page buttons change the page; nothing is reached by a swipe alone.
	let { layout, context }: { layout: Layout; context: TileContext } = $props();

	const SWIPE_PX = 60;
	let index = $state(0);
	const count = $derived(Math.max(1, layout.pages.length));
	const current = $derived(Math.min(index, count - 1));
	const tiles = $derived(layout.pages[current]?.tiles ?? []);
	const sensorWords = { connected: 'Connected', connecting: 'Connecting', lost: 'Lost' } as const;

	const span = (size: TileSize) =>
		size === TileSize.TILE_SIZE_2X2 ? 'col-span-2 row-span-2' : size === TileSize.TILE_SIZE_2X1 ? 'col-span-2' : '';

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
	<dl
		class="grid touch-pan-y grid-cols-2 gap-2 landscape:grid-cols-4"
		onpointerdown={down}
		onpointerup={up}
		onpointercancel={() => (from = undefined)}
	>
		{#each tiles as tile, i (i)}
			{@const shown = tileShown(tile.kind, context)}
			<div class="grid content-start gap-1 rounded-xl border p-3 {context.paused ? 'bg-muted' : 'bg-card'} {span(tile.size)}">
				<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{tileName(tile.kind)}</dt>
				<dd class="min-w-0">
					{#if shown.show === 'value'}
						<span class="text-(length:--font-size-title) font-(--heading-weight) tabular-nums">{shown.value}</span>
					{:else if shown.show === 'missing'}
						<span class="text-(length:--font-size-title) font-(--heading-weight)">{DASH}</span>
						<span class="block text-(length:--font-size-secondary-sm)">{shown.source}</span>
					{:else if shown.show === 'track'}
						<TrackLine points={shown.points} units={context.units} label="Track so far, north up" />
					{:else if shown.rows.length === 0}
						<span>No sensors yet</span>
					{:else}
						<ul class="grid gap-1">
							{#each shown.rows as row, r (r)}
								<li>{row.name}: {sensorWords[row.state]}</li>
							{/each}
						</ul>
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
	{#if count > 1}
		<div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
			<Button variant="outline" disabled={current === 0} onclick={() => go(current - 1)}>Previous page</Button>
			<p aria-live="polite" class="text-center tabular-nums">Page {current + 1} of {count}</p>
			<Button variant="outline" disabled={current === count - 1} onclick={() => go(current + 1)}>Next page</Button>
		</div>
	{/if}
</section>
