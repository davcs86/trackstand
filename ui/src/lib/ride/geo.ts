// GPS distance and speed from fixes. Pure; the recorder feeds it the browser's position events.

export type LatLon = { lat: number; lon: number };
/** A position fix; t is in milliseconds, speed in m/s when the platform supplies it (Bluefy does not). */
export type Fix = LatLon & { accuracy: number; t: number; speed?: number | null };

const EARTH_RADIUS_M = 6_371_008.8;
/** A fix less accurate than this adds nothing. */
export const MAX_ACCURACY_M = 30;
/** A step implying a faster speed than this is a jump, not riding. */
export const MAX_STEP_SPEED_MS = 25;

const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineM(a: LatLon, b: LatLon): number {
	const dLat = rad(b.lat - a.lat);
	const dLon = rad(b.lon - a.lon);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
	return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

const isGood = (fix: Fix) => fix.accuracy <= MAX_ACCURACY_M; // false for NaN too

/** Accumulates distance over accepted fixes. A rejected fix leaves the baseline alone. */
export class GpsDistance {
	private last: Fix | undefined;

	/** The last good fix: what speedFrom measures from. Read it before pushing the fix being measured. */
	get baseline(): Fix | undefined {
		return this.last;
	}

	/** Returns the metres added by this fix. */
	push(fix: Fix): number {
		if (!isGood(fix)) return 0;
		const prev = this.last;
		if (!prev) {
			this.last = fix;
			return 0;
		}
		const dt = (fix.t - prev.t) / 1000;
		if (dt <= 0) return 0; // keep the baseline: a stale or duplicate fix must not rewind it
		const d = haversineM(prev, fix);
		this.last = fix; // a jump becomes the baseline: the next step is measured from where the phone now is
		return d / dt > MAX_STEP_SPEED_MS ? 0 : d;
	}
}

/**
 * Speed in m/s, or undefined when the fix cannot support one: accuracy over the limit, a step over 25 m/s,
 * a supplied speed outside 0 to 25 m/s (the server refuses a negative one), or nothing to measure from. The
 * fix's own speed is used when supplied, else the positions of prev (the GpsDistance baseline) and fix.
 */
export function speedFrom(fix: Fix, prev: Fix | undefined): number | undefined {
	if (!isGood(fix)) return undefined;
	if (fix.speed != null)
		return Number.isFinite(fix.speed) && fix.speed >= 0 && fix.speed <= MAX_STEP_SPEED_MS ? fix.speed : undefined;
	if (!prev) return undefined;
	const dt = (fix.t - prev.t) / 1000;
	if (dt <= 0) return undefined;
	const v = haversineM(prev, fix) / dt;
	return v <= MAX_STEP_SPEED_MS ? v : undefined;
}
