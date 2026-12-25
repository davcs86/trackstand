// The tile URL setting (design § 7): where map tiles come from, or nothing when maps are off.
import type { TrackInput } from './track.js';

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

/** The track's runs of [lat, lon]: a point after a break or a stretch not recorded starts a new one, so no line crosses it. */
export function segmentsOf(points: TrackInput[]): [number, number][][] {
	const out: [number, number][][] = [];
	for (const p of points) {
		if (p.breakBefore || p.unrecordedBefore || out.length === 0) out.push([]);
		out.at(-1)!.push([p.lat, p.lon]);
	}
	return out;
}

/** The stretches that were not recorded, each as the points either side of it. */
export function gapsOf(points: TrackInput[]): [number, number][][] {
	return points.flatMap((p, i) => {
		if (i === 0 || !p.unrecordedBefore) return [];
		const before = points[i - 1];
		return [[[before.lat, before.lon], [p.lat, p.lon]] as [number, number][]];
	});
}
