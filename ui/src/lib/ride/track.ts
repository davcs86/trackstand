// The drawn track (design § 7): a ride's fixes as an SVG path fitted to a box, north up. Pure, no DOM: the server draws
// it for history, and the phone for the ride screen.

export type TrackInput = { lat: number; lon: number; breakBefore?: boolean };
export type FittedTrack = {
	/** The path's `d`: one subpath ("M") per run of points, so no line crosses a break. Empty with no points. */
	d: string;
	start: [number, number];
	end: [number, number];
	scaleBar: { px: number; label: string };
};

const EARTH_RADIUS_M = 6_378_137;
const PAD = 14;
const SCALE_BAR_MAX_SHARE = 0.3;
const M_PER_FOOT = 0.3048;
const M_PER_MILE = 1609.344;

/** Web Mercator, in radians: x east, y north. */
const mercator = (p: { lat: number; lon: number }): [number, number] => [
	(p.lon * Math.PI) / 180,
	Math.log(Math.tan(Math.PI / 4 + (p.lat * Math.PI) / 360))
];

/** The largest 1, 2 or 5 times a power of ten that is at most x. */
function niceBelow(x: number): number {
	const p = 10 ** Math.floor(Math.log10(x));
	for (const m of [5, 2, 1]) if (m * p <= x) return m * p;
	return p;
}

function scaleBarFor(metresPerPx: number, maxPx: number, units: 'metric' | 'imperial') {
	const max = metresPerPx * maxPx;
	if (units === 'imperial') {
		const feet = max / M_PER_FOOT;
		const [length, label] =
			max >= M_PER_MILE
				? [niceBelow(max / M_PER_MILE) * M_PER_MILE, `${niceBelow(max / M_PER_MILE)} mi`]
				: [niceBelow(feet) * M_PER_FOOT, `${niceBelow(feet)} ft`];
		return { px: length / metresPerPx, label };
	}
	const m = niceBelow(max);
	return { px: m / metresPerPx, label: m >= 1000 ? `${m / 1000} km` : `${m} m` };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Fits the points into `box`, keeping the aspect (Web Mercator, north up) and a margin for the marks. A point with
 * `breakBefore` starts a new subpath. A lone point is drawn as a dot (`h0` with a round cap); no points give an empty
 * path with the marks at the box's centre.
 */
export function fitTrack(
	points: TrackInput[],
	box: { w: number; h: number },
	units: 'metric' | 'imperial' = 'metric'
): FittedTrack {
	const centre: [number, number] = [r1(box.w / 2), r1(box.h / 2)];
	if (points.length === 0) return { d: '', start: centre, end: centre, scaleBar: { px: 0, label: '' } };
	const xy = points.map(mercator);
	const xs = xy.map((p) => p[0]);
	const ys = xy.map((p) => p[1]);
	const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
	const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
	const innerW = Math.max(1, box.w - 2 * PAD);
	const innerH = Math.max(1, box.h - 2 * PAD);
	// A track of one place has no extent: give it a 100 m square so the dot sits in the middle.
	const minSpan = 100 / EARTH_RADIUS_M;
	const spanX = Math.max(x1 - x0, minSpan);
	const spanY = Math.max(y1 - y0, minSpan);
	const scale = Math.min(innerW / spanX, innerH / spanY);
	const offX = (box.w - (x1 - x0) * scale) / 2;
	const offY = (box.h - (y1 - y0) * scale) / 2;
	const at = (p: [number, number]): [number, number] => [r1(offX + (p[0] - x0) * scale), r1(box.h - offY - (p[1] - y0) * scale)];

	let d = '';
	let run = 0;
	const close = () => {
		if (run === 1) d += 'h0';
	};
	xy.forEach((p, i) => {
		const [x, y] = at(p);
		if (i === 0 || points[i].breakBefore) {
			close();
			d += `${d ? ' ' : ''}M${x} ${y}`;
			run = 1;
		} else {
			d += ` L${x} ${y}`;
			run++;
		}
	});
	close();

	const lats = points.map((p) => p.lat);
	const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
	const metresPerPx = (EARTH_RADIUS_M * Math.cos((midLat * Math.PI) / 180)) / scale;
	return {
		d,
		start: at(xy[0]),
		end: at(xy.at(-1)!),
		scaleBar: scaleBarFor(metresPerPx, box.w * SCALE_BAR_MAX_SHARE, units)
	};
}
