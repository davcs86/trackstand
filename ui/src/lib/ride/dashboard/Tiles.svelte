<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import TrackLine from '../../components/TrackLine.svelte';
	import { TileSize, type Tile } from '../../gen/trackstand/v1/profile_pb.js';
	import { DASH, ems, tileName, tileShown, tileUnit, type TileContext } from './tiles.js';

	// One page of tiles. over: drawn in front of a tile, which it can fill with "absolute inset-0".
	// fill: on a phone the rows share the height of what holds them, and the columns follow the way it is turned. What
	// holds them is a size container (cqh): a number stands in the part of its tile that is in view without a scroll.
	let {
		tiles,
		context,
		over,
		fill = false,
		class: className = '',
		...rest
	}: { tiles: Tile[]; context: TileContext; over?: Snippet<[number]>; fill?: boolean } & HTMLAttributes<HTMLDListElement> = $props();

	const sensorWords = { connected: 'Connected', connecting: 'Connecting', lost: 'Lost' } as const;

	/** The largest size of a tile's number, in rem; words take half of it. */
	const largest = (size: TileSize) => (size === TileSize.TILE_SIZE_2X2 ? 6 : size === TileSize.TILE_SIZE_2X1 ? 4 : 3);
	/** A number stands on one line: as large as its length lets it be in its tile. The half pixels: some systems round
	 * the width of each figure to whole ones. */
	const numberSize = (text: string, size: TileSize) =>
		`min(${largest(size)}rem, (100cqi - ${text.length / 2}px) / ${ems(text).toFixed(3)}${fill ? ', 100cqh - 3rem' : ''})`;
	const wordsSize = (size: TileSize) => `min(${largest(size) / 2}rem, max(12px, ${(50 / ems('0:00:00')).toFixed(1)}cqi))`;

	const span = (size: TileSize) =>
		size === TileSize.TILE_SIZE_2X2 ? 'col-span-2 row-span-2' : size === TileSize.TILE_SIZE_2X1 ? 'col-span-2' : '';
</script>

<!-- Two columns up to 599 px of its own width, four from 600 px. -->
<div class="@container grid">
	<dl
		class="grid gap-2 {fill
			? 'auto-rows-[minmax(min-content,1fr)] grid-cols-2 landscape:@min-[20rem]:grid-cols-4'
			: 'grid-cols-2 @min-[600px]:grid-cols-4'} {className}"
		{...rest}
	>
		{#each tiles as tile, i (i)}
			{@const shown = tileShown(tile.kind, context)}
			{@const unit = tileUnit(tile.kind, context.units)}
			<div
				class="@container relative grid min-h-22 grid-rows-[auto_1fr] gap-1 rounded-xl border {fill ? 'p-3' : 'p-[12px]'} {context.paused
					? 'bg-muted'
					: 'bg-card'} {span(tile.size)}"
			>
				<dt class="text-(length:--font-size-body) leading-tight wrap-anywhere text-muted-foreground {fill ? '-mr-2' : ''}">
					{tileName(tile.kind)}{unit ? `, ${unit}` : ''}
				</dt>
				<dd class="min-w-0 {fill ? 'grid h-[min(100%,calc(100cqh-3rem))] grid-cols-1 content-center-safe' : 'self-center'}">
					{#if shown.show === 'value'}
						{@render number(shown.value, tile.size)}
					{:else if shown.show === 'words'}
						<span class="block leading-tight font-(--heading-weight)" style:font-size={wordsSize(tile.size)}>{shown.value}</span>
					{:else if shown.show === 'missing'}
						{@render number(DASH, tile.size)}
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
</div>

{#snippet number(text: string, size: TileSize)}
	<span class="block leading-none font-(--heading-weight) whitespace-nowrap tabular-nums" style:font-size={numberSize(text, size)}>{text}</span>
{/snippet}
