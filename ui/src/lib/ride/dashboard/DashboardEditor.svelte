<script lang="ts">
	import { Button, Card, ToggleGroup } from '@hom3lab/tenant-kit-ui';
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
		moveTile,
		removePage,
		removeTile,
		resizeTile
	} from './layout.js';
	import { TILE_KINDS, TILE_SIZES, tileName } from './tiles.js';

	// "Edit dashboard" (design § 8): every change is a button (no drag), made to the layout the page holds until it
	// saves it.
	let { layout = $bindable() }: { layout: Layout } = $props();

	// The kind each page's "Add tile" adds, by page.
	let adding = $state<Record<number, string>>({});
	const kindToAdd = (p: number) => Number(adding[p] ?? TileKind.SPEED) as TileKind;
</script>

<div class="grid gap-4">
	{#each layout.pages as page, p (p)}
		<Card.Root>
			<Card.Header>
				<Card.Title level={2}>Page {p + 1}</Card.Title>
				<Card.Description>{page.tiles.length === 1 ? '1 tile' : `${page.tiles.length} tiles`}</Card.Description>
			</Card.Header>
			<Card.Content class="grid gap-3">
				{#if page.tiles.length > 0}
					<ol class="grid gap-3">
						{#each page.tiles as tile, t (t)}
							{@const at = { page: p, tile: t }}
							{@const name = tileName(tile.kind)}
							<li class="grid gap-2 rounded-xl border p-3">
								<div role="group" aria-label="Tile {t + 1} of page {p + 1}: {name}" class="grid gap-2">
									<p class="font-semibold">{name}</p>
									<ToggleGroup.Root
										type="single"
										aria-label="Size of {name}"
										value={String(tile.size)}
										onValueChange={(v: string) => {
											if (v) layout = resizeTile(layout, at, Number(v) as TileSize);
										}}
									>
										{#each TILE_SIZES as s (s.size)}
											<ToggleGroup.Item value={String(s.size)}>{s.name}</ToggleGroup.Item>
										{/each}
									</ToggleGroup.Root>
									<div class="grid grid-cols-3 gap-2">
										<Button
											variant="outline"
											disabled={!canMoveTile(layout, at, -1)}
											onclick={() => (layout = moveTile(layout, at, -1))}>Earlier</Button
										>
										<Button
											variant="outline"
											disabled={!canMoveTile(layout, at, 1)}
											onclick={() => (layout = moveTile(layout, at, 1))}>Later</Button
										>
										<Button variant="outline" onclick={() => (layout = removeTile(layout, at))}>Remove</Button>
									</div>
								</div>
							</li>
						{/each}
					</ol>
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
				<Button variant="outline" disabled={!canMovePage(layout, p, -1)} onclick={() => (layout = movePage(layout, p, -1))}
					>Move page {p + 1} earlier</Button
				>
				<Button variant="outline" disabled={!canMovePage(layout, p, 1)} onclick={() => (layout = movePage(layout, p, 1))}
					>Move page {p + 1} later</Button
				>
				<Button variant="outline" disabled={!canRemovePage(layout)} onclick={() => (layout = removePage(layout, p))}
					>Remove page {p + 1}</Button
				>
			</Card.Footer>
		</Card.Root>
	{/each}
	<Button variant="outline" disabled={!canAddPage(layout)} onclick={() => (layout = addPage(layout))}>Add page</Button>
</div>
