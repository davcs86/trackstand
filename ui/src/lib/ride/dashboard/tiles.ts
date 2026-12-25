// What each dashboard tile shows (design § 8), from the recorder's live figures: pure, no DOM. A reading (speed, heart
// rate and zone, cadence, power, 3 s power) whose source is absent from the newest sample shows a dash and the missing
// source's name, never a number from before it went. A ride figure (distance, average and maximum speed, ascent) keeps
// its value so far through a dropout, and shows the dash only while the ride has never had its source.
import { TileKind, TileSize } from '../../gen/trackstand/v1/profile_pb';
import { RideKind, type Sample } from '../../gen/trackstand/v1/rides_pb';
import type { LiveFigures } from '../recorder';
import type { TrackInput } from '../track';
import { formatAscent, formatDistance, formatDuration, formatSpeed, type Units } from '../units';

export const DASH = '—';

/** A fix with an accuracy worse than this is not drawn (api/internal/track MaxAccuracyM). */
const MAX_ACCURACY_M = 30;
/** The most points the track tile draws: it is repainted every second, so a long ride is thinned to this. */
export const TRACK_TILE_POINTS = 1000;

/** The tile kinds in the order the editor offers them, with the words a tile and the editor show. */
export const TILE_KINDS: { kind: TileKind; name: string }[] = [
	{ kind: TileKind.SPEED, name: 'Speed' },
	{ kind: TileKind.AVG_SPEED, name: 'Average speed' },
	{ kind: TileKind.MAX_SPEED, name: 'Maximum speed' },
	{ kind: TileKind.DISTANCE, name: 'Distance' },
	{ kind: TileKind.RIDE_TIME, name: 'Ride time' },
	{ kind: TileKind.MOVING_TIME, name: 'Moving time' },
	{ kind: TileKind.CLOCK, name: 'Clock' },
	{ kind: TileKind.HEART_RATE, name: 'Heart rate' },
	{ kind: TileKind.HR_ZONE, name: 'Heart-rate zone' },
	{ kind: TileKind.CADENCE, name: 'Cadence' },
	{ kind: TileKind.POWER, name: 'Power' },
	{ kind: TileKind.POWER_3S, name: '3 s power' },
	{ kind: TileKind.ASCENT, name: 'Approx. ascent' },
	{ kind: TileKind.TRACK, name: 'Track' },
	{ kind: TileKind.SENSORS, name: 'Sensors' }
];

export const tileName = (kind: TileKind): string => TILE_KINDS.find((k) => k.kind === kind)?.name ?? 'Tile';

/** What a tile's number counts, whether it has one now or not; undefined for a time, a zone and what is no number. */
export function tileUnit(kind: TileKind, units: Units): string | undefined {
	const of = (formatted: string) => formatted.split(' ')[1];
	switch (kind) {
		case TileKind.SPEED:
		case TileKind.AVG_SPEED:
		case TileKind.MAX_SPEED:
			return of(formatSpeed(0, units));
		case TileKind.DISTANCE:
			return of(formatDistance(0, units));
		case TileKind.HEART_RATE:
			return 'bpm';
		case TileKind.CADENCE:
			return 'rpm';
		case TileKind.POWER:
		case TileKind.POWER_3S:
			return 'W';
		case TileKind.ASCENT:
			return of(formatAscent(0, units));
		default:
			return undefined;
	}
}

/** How wide a number is in its own font size: tabular digits, narrow marks, and the dash. */
export const ems = (text: string): number =>
	[...text].reduce((sum, c) => sum + (/\d/.test(c) ? 0.635 : /[.:]/.test(c) ? 0.31 : 1), 0);

export const TILE_SIZES: { size: TileSize; name: string }[] = [
	{ size: TileSize.TILE_SIZE_1X1, name: 'Small' },
	{ size: TileSize.TILE_SIZE_2X1, name: 'Wide' },
	{ size: TileSize.TILE_SIZE_2X2, name: 'Large' }
];

export type SensorRow = { name: string; state: 'connected' | 'connecting' | 'lost' };

export type TileContext = {
	figures: LiveFigures;
	units: Units;
	rideKind: RideKind;
	zoneFloors: number[];
	/** Wall-clock epoch milliseconds, for the clock tile. */
	nowMs: number;
	sensors: SensorRow[];
	/** The ride is paused: nothing is recorded, so a reading shows a dash. The ride's own figures stay. */
	paused?: boolean;
};

export type TileShown =
	| { show: 'value'; value: string }
	/** Words in place of a number: the zone. */
	| { show: 'words'; value: string }
	| { show: 'missing'; source: string }
	| { show: 'track'; points: TrackInput[] }
	| { show: 'sensors'; rows: SensorRow[] };

const value = (v: string): TileShown => ({ show: 'value', value: v });
/** The number of "28.8 km/h"; its unit stands beside the tile's name. */
const number = (formatted: string): TileShown => value(formatted.split(' ')[0]);
const missing = (source: string): TileShown => ({ show: 'missing', source });

/** The mean of the newest three samples that carry power, rounded; undefined when none does. */
export function power3s(samples: readonly Sample[]): number | undefined {
	const last: number[] = [];
	for (let i = samples.length - 1; i >= 0 && last.length < 3; i--) {
		const p = samples[i].power;
		if (p != null) last.push(p);
	}
	return last.length === 0 ? undefined : Math.round(last.reduce((a, b) => a + b, 0) / last.length);
}

/**
 * The ride's fixes so far, as the drawn track takes them: a fix after a gap starts a new line; rough fixes are left out.
 * Past TRACK_TILE_POINTS, an even spread of them, with the first, the last, and each break and the fix before it.
 */
export function trackPoints(samples: readonly Sample[]): TrackInput[] {
	const out: TrackInput[] = [];
	let gap = false;
	for (const s of samples) {
		gap ||= s.gap;
		if (s.lat == null || s.lon == null || (s.accuracy != null && s.accuracy > MAX_ACCURACY_M)) continue;
		out.push({ lat: s.lat, lon: s.lon, breakBefore: out.length > 0 && gap });
		gap = false;
	}
	return thin(out, TRACK_TILE_POINTS);
}

/** At most `limit` of `points` (more only when the breaks alone need more), each break kept with the point before it. */
function thin(points: TrackInput[], limit: number): TrackInput[] {
	const n = points.length;
	if (n <= limit) return points;
	const keep = new Uint8Array(n);
	keep[0] = keep[n - 1] = 1;
	for (let i = 1; i < n; i++) if (points[i].breakBefore) keep[i] = keep[i - 1] = 1;
	const room = limit - keep.reduce((a, b) => a + b, 0);
	for (let k = 0; k < room; k++) keep[Math.floor((k * n) / room)] = 1;
	return points.filter((_, i) => keep[i] === 1);
}

/** "Zone 3", or "Below zone 1" under the first floor. */
function zoneWords(floors: number[], hr: number): string {
	let z = 0;
	floors.forEach((f, i) => {
		if (f <= hr) z = i + 1;
	});
	return z === 0 ? 'Below zone 1' : `Zone ${z}`;
}

const READINGS = new Set([TileKind.SPEED, TileKind.HEART_RATE, TileKind.HR_ZONE, TileKind.CADENCE, TileKind.POWER, TileKind.POWER_3S]);

const hadSpeed = (samples: readonly Sample[]) => samples.some((x) => x.speed != null);

const pad = (n: number) => String(n).padStart(2, '0');

export function tileShown(kind: TileKind, ctx: TileContext): TileShown {
	const { figures, units } = ctx;
	if (ctx.paused && READINGS.has(kind)) return value(DASH);
	const s = figures.sample;
	const sum = figures.summary;
	// Speed and distance come from the wheel sensor, or on a route ride from GPS when there is none.
	const speedSource = ctx.rideKind === RideKind.ROUTE ? 'GPS' : 'Speed sensor';
	switch (kind) {
		case TileKind.SPEED:
			return s?.speed == null ? missing(speedSource) : number(formatSpeed(s.speed, units));
		case TileKind.AVG_SPEED:
			return !hadSpeed(figures.samples) ? missing(speedSource) : number(formatSpeed(sum.avgSpeed, units));
		case TileKind.MAX_SPEED:
			return !hadSpeed(figures.samples) ? missing(speedSource) : number(formatSpeed(sum.maxSpeed, units));
		case TileKind.DISTANCE:
			return !sum.hasDistance ? missing(speedSource) : number(formatDistance(sum.distanceM, units));
		case TileKind.RIDE_TIME:
			return value(formatDuration(figures.elapsedMs / 1000));
		case TileKind.MOVING_TIME:
			return value(formatDuration(sum.movingS));
		case TileKind.CLOCK: {
			const d = new Date(ctx.nowMs);
			return value(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
		}
		case TileKind.HEART_RATE:
			return s?.hr == null ? missing('Heart rate sensor') : value(String(s.hr));
		case TileKind.HR_ZONE:
			return s?.hr == null ? missing('Heart rate sensor') : { show: 'words', value: zoneWords(ctx.zoneFloors, s.hr) };
		case TileKind.CADENCE:
			return s?.cadence == null ? missing('Cadence sensor') : value(String(s.cadence));
		case TileKind.POWER:
			return s?.power == null ? missing('Power meter') : value(String(s.power));
		case TileKind.POWER_3S:
			return s?.power == null ? missing('Power meter') : value(String(power3s(figures.samples)));
		case TileKind.ASCENT:
			return !sum.hasAscent ? missing('GPS') : number(formatAscent(sum.ascentM, units));
		case TileKind.TRACK: {
			const points = trackPoints(figures.samples);
			return points.length === 0 ? missing('GPS') : { show: 'track', points };
		}
		case TileKind.SENSORS:
			return { show: 'sensors', rows: ctx.sensors };
		default:
			return value(DASH);
	}
}
