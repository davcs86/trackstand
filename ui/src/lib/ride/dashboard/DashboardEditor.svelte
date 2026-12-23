<script lang="ts">
	import { Button, Card, ToggleGroup } from '@hom3lab/tenant-kit-ui';
	import { tick } from 'svelte';
	import { TileKind, TileSize, type Layout } from '../../gen/trackstand/v1/profile_pb.js';
	import {
		addPage,
		addTile,
		canAddPage,
		canAddTile,
		canMovePage,
		canMoveTile,
		canRemovePage,
		movePage,
		moveTarget,
		moveTile,
		removePage,
		removeTile,
		resizeTile,
		type At
	} from './layout.js';
	import Tiles from './Tiles.svelte';
	import { TILE_KINDS, TILE_SIZES, tileName, type TileContext } from './tiles.js';

	// "Edit dashboard" (design § 8): each page as the ride screen draws it, with example figures; the tile selected there
	// is changed by one row of buttons (no drag). Changes go to the layout the page holds until it saves it.
	let { layout = $bindable(), example }: { layout: Layout; example: TileContext } = $props();

	let selected = $state.raw<At>();
	let list: HTMLElement;

	/** Keeps the keyboard's place when the button that was pressed has gone, or is disabled now. */
	async function keepFocus(at: At) {
		await tick();
		if (document.activeElement && document.activeElement !== document.body && !document.activeElement.matches(':disabled')) return;
		const last = (layout.pages[at.page]?.tiles.length ?? 0) - 1;
		const place = last < 0 ? `#add-${at.page}` : `[data-tile="${at.page}-${Math.min(at.tile, last)}"]`;
		list.querySelector<HTMLElement>(place)?.focus();
	}

	function move(at: At, delta: -1 | 1) {
		const to = moveTarget(layout, at, delta);
		if (!to) return;
		layout = moveTile(layout, at, delta);
		selected = to;
		void keepFocus(to);
	}

	function remove(at: At) {
		layout = removeTile(layout, at);
		selected = undefined;
		void keepFocus(at);
	}

	function changePages(next: Layout) {
		layout = next;
		selected = undefined;
	}

	// The kind each page's "Add tile" adds, by page.
	let adding = $state<Record<number, string>>({});
	const kindToAdd = (p: number) => Number(adding[p] ?? TileKind.SPEED) as TileKind;
</script>

<div bind:this={list} class="grid gap-4">
	{#each layout.pages as page, p (p)}
		<Card.Root>
			<Card.Header>
				<Card.Title level={2}>Page {p + 1}</Card.Title>
				<Card.Description>
					{page.tiles.length === 1 ? '1 tile' : `${page.tiles.length} tiles`}, with example figures
				</Card.Description>
			</Card.Header>
			<Card.Content class="grid gap-3">
				{#if page.tiles.length > 0}
					<Tiles tiles={page.tiles} context={example}>
						{#snippet over(t)}
							{@const pressed = selected?.page === p && selected.tile === t}
							<button
								type="button"
								data-tile="{p}-{t}"
								aria-label="Tile {t + 1} of page {p + 1}: {tileName(page.tiles[t].kind)}"
								aria-pressed={pressed}
								class="absolute -inset-px grid content-start justify-items-end rounded-xl border-2 p-2 {pressed
									? 'border-primary'
									: 'border-transparent'}"
								onclick={() => (selected = pressed ? undefined : { page: p, tile: t })}
							>
								{#if pressed}<span aria-hidden="true">✓</span>{/if}
							</button>
						{/snippet}
					</Tiles>
					{@const at = selected}
					{@const tile = at?.page === p ? page.tiles[at.tile] : undefined}
					{#if at && tile}
						{@const name = tileName(tile.kind)}
						<div role="group" aria-label="Change {name}" class="flex flex-wrap items-center gap-2">
							<ToggleGroup.Root
								type="single"
								class="flex grow gap-2"
								aria-label="Size of {name}"
								value={String(tile.size)}
								onValueChange={(v: string) => {
									if (v) layout = resizeTile(layout, at, Number(v) as TileSize);
								}}
							>
								{#each TILE_SIZES as s (s.size)}
									<ToggleGroup.Item class="flex-1" value={String(s.size)}>{s.name}</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
							<div class="flex grow gap-2 *:flex-1">
								<Button variant="outline" size="sm" disabled={!canMoveTile(layout, at, -1)} onclick={() => move(at, -1)}>Earlier</Button>
								<Button variant="outline" size="sm" disabled={!canMoveTile(layout, at, 1)} onclick={() => move(at, 1)}>Later</Button>
								<Button variant="outline" size="sm" onclick={() => remove(at)}>Remove</Button>
							</div>
						</div>
					{:else}
						<p class="text-(length:--font-size-secondary) text-muted-foreground">Select a tile to size, move or remove it.</p>
					{/if}
				{:else}
					<p>No tiles on this page yet.</p>
				{/if}
				<div class="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
					<div class="grid gap-1.5">
						<label for="add-{p}" class="font-semibold">Tile to add to page {p + 1}</label>
						<div class="relative">
							<select
								id="add-{p}"
								bind:value={adding[p]}
								class="h-(--control-height) w-full min-w-0 appearance-none rounded-(--radius-input) border border-input bg-background pr-9 pl-3 text-(length:--font-size-input) text-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/32 focus-visible:outline-none"
							>
								{#each TILE_KINDS as k (k.kind)}
									<option value={String(k.kind)}>{k.name}</option>
								{/each}
							</select>
							<svg
								aria-hidden="true"
								viewBox="0 0 16 16"
								class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 fill-none stroke-current"
								stroke-width="2"><path d="M4 6l4 4 4-4" /></svg
							>
						</div>
					</div>
					<Button
						variant="outline"
						disabled={!canAddTile(layout, p)}
						onclick={() => (layout = addTile(layout, p, kindToAdd(p)))}>Add to page {p + 1}</Button
					>
				</div>
			</Card.Content>
			<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
				<Button variant="outline" disabled={!canMovePage(layout, p, -1)} onclick={() => changePages(movePage(layout, p, -1))}
					>Move page {p + 1} earlier</Button
				>
				<Button variant="outline" disabled={!canMovePage(layout, p, 1)} onclick={() => changePages(movePage(layout, p, 1))}
					>Move page {p + 1} later</Button
				>
				<Button variant="outline" disabled={!canRemovePage(layout)} onclick={() => changePages(removePage(layout, p))}
					>Remove page {p + 1}</Button
				>
			</Card.Footer>
		</Card.Root>
	{/each}
	<Button variant="outline" disabled={!canAddPage(layout)} onclick={() => (layout = addPage(layout))}>Add page</Button>
</div>
