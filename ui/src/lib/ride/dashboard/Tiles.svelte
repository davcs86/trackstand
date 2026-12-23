<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import TrackLine from '../../components/TrackLine.svelte';
	import { TileSize, type Tile } from '../../gen/trackstand/v1/profile_pb.js';
	import { DASH, tileName, tileShown, type TileContext } from './tiles.js';

	// One page of tiles: the ride screen's, and the editor's preview of it.
	// over: drawn in front of a tile, which it can fill with "absolute inset-0".
	let {
		tiles,
		context,
		over,
		class: className = '',
		...rest
	}: { tiles: Tile[]; context: TileContext; over?: Snippet<[number]> } & HTMLAttributes<HTMLDListElement> = $props();

	const sensorWords = { connected: 'Connected', connecting: 'Connecting', lost: 'Lost' } as const;

	// "100.25 km" takes 5.2 em: a figure is the title's size where that fits its tile, and smaller to stay on one line.
	const figure = 'text-[length:clamp(1.25rem,19cqi,var(--font-size-title))] font-(--heading-weight)';

	const span = (size: TileSize) =>
		size === TileSize.TILE_SIZE_2X2 ? 'col-span-2 row-span-2' : size === TileSize.TILE_SIZE_2X1 ? 'col-span-2' : '';
</script>

<dl class="grid grid-cols-2 gap-2 {className}" {...rest}>
	{#each tiles as tile, i (i)}
		{@const shown = tileShown(tile.kind, context)}
		<div class="@container relative grid content-start gap-1 rounded-xl border p-3 {context.paused ? 'bg-muted' : 'bg-card'} {span(tile.size)}">
			<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{tileName(tile.kind)}</dt>
			<dd class="min-w-0">
				{#if shown.show === 'value'}
					<span class="{figure} tabular-nums">{shown.value}</span>
				{:else if shown.show === 'missing'}
					<span class={figure}>{DASH}</span>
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
				{/if}{@render over?.(i)}
			</dd>
		</div>
	{/each}
</dl>
