// The dashboard's layout edits (design § 8): pure, each returning a new Layout and leaving its input as it was. An
// edit the layout's limits refuse (profile.proto: 1 to 8 pages, 16 tiles a page) returns the layout unchanged; the
// editor asks the can* functions first to disable its buttons.
import { clone, create } from '@bufbuild/protobuf';
import {
	DashboardPageSchema,
	LayoutSchema,
	TileSchema,
	TileSize,
	type Layout,
	type TileKind
} from '../../gen/trackstand/v1/profile_pb';

export const MAX_PAGES = 8;
export const MAX_TILES = 16;

/** Where a tile is: its page and its place on it, from 0. */
export type At = { page: number; tile: number };

const copy = (layout: Layout): Layout => clone(LayoutSchema, layout);
const tileAt = (layout: Layout, at: At) => layout.pages[at.page]?.tiles[at.tile];

export const canAddTile = (layout: Layout, page: number): boolean =>
	(layout.pages[page]?.tiles.length ?? MAX_TILES) < MAX_TILES;

/** Adds a 1×1 tile of `kind` at the end of the page. */
export function addTile(layout: Layout, page: number, kind: TileKind): Layout {
	if (!canAddTile(layout, page)) return layout;
	const next = copy(layout);
	next.pages[page].tiles.push(create(TileSchema, { kind, size: TileSize.TILE_SIZE_1X1 }));
	return next;
}

export function removeTile(layout: Layout, at: At): Layout {
	if (!tileAt(layout, at)) return layout;
	const next = copy(layout);
	next.pages[at.page].tiles.splice(at.tile, 1);
	return next;
}

export function resizeTile(layout: Layout, at: At, size: TileSize): Layout {
	if (!tileAt(layout, at) || size === TileSize.TILE_SIZE_UNSPECIFIED) return layout;
	const next = copy(layout);
	next.pages[at.page].tiles[at.tile].size = size;
	return next;
}

/**
 * Where moving the tile one place earlier (-1) or later (+1) puts it: within its page, or past the page's edge to the
 * end of the page before or the start of the page after, when that page has room. Undefined when it cannot move.
 */
export function moveTarget(layout: Layout, at: At, delta: -1 | 1): At | undefined {
	const tiles = layout.pages[at.page]?.tiles;
	if (!tiles?.[at.tile]) return undefined;
	const to = at.tile + delta;
	if (to >= 0 && to < tiles.length) return { page: at.page, tile: to };
	const page = at.page + delta;
	const other = layout.pages[page];
	if (!other || other.tiles.length >= MAX_TILES) return undefined;
	return { page, tile: delta < 0 ? other.tiles.length : 0 };
}

export const canMoveTile = (layout: Layout, at: At, delta: -1 | 1): boolean => moveTarget(layout, at, delta) !== undefined;

export function moveTile(layout: Layout, at: At, delta: -1 | 1): Layout {
	const to = moveTarget(layout, at, delta);
	if (!to) return layout;
	const next = copy(layout);
	const [tile] = next.pages[at.page].tiles.splice(at.tile, 1);
	next.pages[to.page].tiles.splice(to.tile, 0, tile);
	return next;
}

export const canAddPage = (layout: Layout): boolean => layout.pages.length < MAX_PAGES;

/** Adds an empty page at the end. */
export function addPage(layout: Layout): Layout {
	if (!canAddPage(layout)) return layout;
	const next = copy(layout);
	next.pages.push(create(DashboardPageSchema));
	return next;
}

export const canRemovePage = (layout: Layout): boolean => layout.pages.length > 1;

/** Removes the page and its tiles; the last page stays. */
export function removePage(layout: Layout, page: number): Layout {
	if (!canRemovePage(layout) || !layout.pages[page]) return layout;
	const next = copy(layout);
	next.pages.splice(page, 1);
	return next;
}

export const canMovePage = (layout: Layout, page: number, delta: -1 | 1): boolean =>
	page >= 0 && page < layout.pages.length && page + delta >= 0 && page + delta < layout.pages.length;

export function movePage(layout: Layout, page: number, delta: -1 | 1): Layout {
	if (!canMovePage(layout, page, delta)) return layout;
	const next = copy(layout);
	const [moved] = next.pages.splice(page, 1);
	next.pages.splice(page + delta, 0, moved);
	return next;
}
