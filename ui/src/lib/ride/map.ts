// The tile URL setting (design § 7): where map tiles come from, or nothing when maps are off.

export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/**
 * The tile template for a raw `MAP_TILE_URL`: unset is the default; empty, blank, or anything that is not an http(s) URL
 * with {z}, {x} and {y} turns maps off (an empty string).
 */
export function tileUrlFrom(raw: string | undefined): string {
	if (raw === undefined) return DEFAULT_TILE_URL;
	const url = raw.trim();
	return /^https?:\/\//.test(url) && ['{z}', '{x}', '{y}'].every((p) => url.includes(p)) ? url : '';
}

/** The track's runs of [lat, lon]: a point with `breakBefore` starts a new one, so no line crosses a break. */
export function segmentsOf(points: { lat: number; lon: number; breakBefore?: boolean }[]): [number, number][][] {
	const out: [number, number][][] = [];
	for (const p of points) {
		if (p.breakBefore || out.length === 0) out.push([]);
		out.at(-1)!.push([p.lat, p.lon]);
	}
	return out;
}
