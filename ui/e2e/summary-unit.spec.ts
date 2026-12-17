import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { fromJson, type JsonValue } from '@bufbuild/protobuf';
import { RideSettingsSchema, RideSummarySchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { GpsDistance, haversineM, speedFrom } from '../src/lib/ride/geo';
import { computeSummary } from '../src/lib/ride/summary';
import { formatDistance, formatSpeed } from '../src/lib/ride/units';

// The phone's summary and GPS distance, without a browser. The rides are the ones the Go tests read.

const ridesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'testdata', 'rides');
const files = readdirSync(ridesDir).filter((f) => f.endsWith('.json')).sort();

const close = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b));

test('there are shared rides to read', () => {
	expect(files.length).toBeGreaterThanOrEqual(8);
});

for (const f of files) {
	test(`summary matches the shared ride ${f}`, () => {
		const ride = JSON.parse(readFileSync(join(ridesDir, f), 'utf8')) as { settings: JsonValue; samples: JsonValue[]; expected: JsonValue };
		const settings = fromJson(RideSettingsSchema, ride.settings);
		const samples = ride.samples.map((s) => fromJson(SampleSchema, s));
		const want = fromJson(RideSummarySchema, ride.expected);
		const got = computeSummary(samples, settings);
		for (const field of RideSummarySchema.fields) {
			const w = want[field.localName as keyof typeof want] as unknown;
			const g = got[field.localName as keyof typeof got] as unknown;
			if (Array.isArray(w)) {
				expect(g, `${f} ${field.name}`).toEqual(w);
			} else if (typeof w === 'number' && (field.scalar === 1 || field.scalar === 2)) {
				expect(close(g as number, w), `${f} ${field.name}: got ${g}, want ${w}`).toBe(true);
			} else {
				expect(g, `${f} ${field.name}`).toEqual(w);
			}
		}
	});
}

test('an empty ride has a zeroed summary with five zones', () => {
	const got = computeSummary([], fromJson(RideSettingsSchema, { wheel_mm: 2105, zone_floors: [95, 114, 133, 152, 171] }));
	expect(got.elapsedS).toBe(0);
	expect(got.zoneS).toEqual([0, 0, 0, 0, 0]);
});

// ~111.2 m per 0.001 degree of latitude.
const fix = (lat: number, t: number, accuracy = 5, speed?: number) => ({ lat, lon: 10, accuracy, t, speed });

test('haversine: one millidegree of latitude is about 111.2 m', () => {
	expect(haversineM({ lat: 0, lon: 10 }, { lat: 0.001, lon: 10 })).toBeCloseTo(111.19, 1);
	expect(haversineM({ lat: 5, lon: 5 }, { lat: 5, lon: 5 })).toBe(0);
});

test('gps: good fixes add their great-circle distance; the first adds nothing', () => {
	const g = new GpsDistance();
	expect(g.push(fix(0, 0))).toBe(0);
	expect(g.push(fix(0.0001, 1000))).toBeCloseTo(11.12, 1);
	expect(g.push(fix(0.0002, 2000))).toBeCloseTo(11.12, 1);
});

test('gps: a 50 m-accuracy fix adds nothing and does not move the baseline', () => {
	const g = new GpsDistance();
	g.push(fix(0, 0));
	expect(g.push(fix(0.0001, 1000, 50))).toBe(0);
	expect(g.push(fix(0.0002, 2000))).toBeCloseTo(22.24, 1); // measured from the last good fix
	expect(g.push(fix(0.0003, 3000, 30.5))).toBe(0);
	expect(g.push(fix(0.0003, 4000, 30))).toBeCloseTo(11.12, 1); // 30 m is accepted
});

test('gps: a 2 km jump in 1 s adds nothing', () => {
	const g = new GpsDistance();
	g.push(fix(0, 0));
	expect(g.push(fix(0.018, 1000))).toBe(0);
	expect(g.push(fix(0.0181, 2000))).toBeCloseTo(11.12, 1); // the jump became the baseline
});

test('gps: a step just under 25 m/s counts, just over does not', () => {
	const g = new GpsDistance();
	g.push(fix(0, 0));
	expect(g.push(fix(24 / 111194.93, 1000))).toBeGreaterThan(23.9);
	const h = new GpsDistance();
	h.push(fix(0, 0));
	expect(h.push(fix(26 / 111194.93, 1000))).toBe(0);
});

test('gps: a fix that is not later than the last one adds nothing', () => {
	const g = new GpsDistance();
	g.push(fix(0, 1000));
	expect(g.push(fix(0.0001, 1000))).toBe(0);
	expect(g.push(fix(0.0001, 500))).toBe(0);
});

test('speedFrom: the fix speed when supplied, else positional from the last good fix (Bluefy)', () => {
	const prev = fix(0, 0);
	expect(speedFrom(fix(0.0001, 1000, 5, 7.5), prev)).toBe(7.5);
	expect(speedFrom(fix(0.0001, 1000, 5, 0), prev)).toBe(0);
	expect(speedFrom(fix(0.0001, 1000), prev)).toBeCloseTo(11.12, 1);
	expect(speedFrom(fix(0.0002, 2000), prev)).toBeCloseTo(11.12, 1); // 22.24 m over 2 s
});

test('speedFrom: no speed (undefined) rather than a spike or a guess', () => {
	const prev = fix(0, 0);
	expect(speedFrom(fix(0.0001, 1000, 50), prev)).toBeUndefined(); // poor positional fix
	expect(speedFrom(fix(0.0001, 1000, 50, 7.5), prev)).toBeUndefined(); // poor fix with its own speed
	expect(speedFrom(fix(0.0001, 1000, Number.NaN), prev)).toBeUndefined();
	expect(speedFrom(fix(0.018, 1000), prev)).toBeUndefined(); // 2 km in 1 s
	expect(speedFrom(fix(0.0001, 1000, 5, 40), prev)).toBeUndefined(); // supplied speed over 25 m/s
	// The server refuses a sample whose speed is negative or not finite: one would strand the ride's upload.
	expect(speedFrom(fix(0.0001, 1000, 5, -1), prev)).toBeUndefined();
	expect(speedFrom(fix(0.0001, 1000, 5, -0.01), prev)).toBeUndefined();
	expect(speedFrom(fix(0.0001, 1000, 5, Number.NaN), prev)).toBeUndefined();
	expect(speedFrom(fix(0.0001, 1000, 5, Number.POSITIVE_INFINITY), prev)).toBeUndefined();
	expect(speedFrom(fix(0.0001, 1000, 5, 25), prev)).toBe(25);
	expect(speedFrom(fix(0.0001, 1000), undefined)).toBeUndefined(); // nothing to measure from
	expect(speedFrom(fix(0.0001, 0), prev)).toBeUndefined(); // no elapsed time
});

test('speedFrom with the GpsDistance baseline: a glitch does not spike the next speed', () => {
	const g = new GpsDistance();
	const a = fix(0, 0);
	g.push(a);
	const bad = fix(0.0001, 1000, 50);
	expect(speedFrom(bad, g.baseline)).toBeUndefined();
	g.push(bad);
	const next = fix(0.0002, 2000);
	expect(speedFrom(next, g.baseline)).toBeCloseTo(11.12, 1); // from the last good fix, over 2 s
});

test('gps: a NaN accuracy is not good', () => {
	const g = new GpsDistance();
	g.push(fix(0, 0));
	expect(g.push(fix(0.0001, 1000, Number.NaN))).toBe(0);
});

test('units: distance and speed, metric and imperial', () => {
	expect(formatDistance(0, 'metric')).toBe('0.00 km');
	expect(formatDistance(12345, 'metric')).toBe('12.35 km');
	expect(formatDistance(16093.44, 'imperial')).toBe('10.00 mi');
	expect(formatSpeed(10, 'metric')).toBe('36.0 km/h');
	expect(formatSpeed(10, 'imperial')).toBe('22.4 mph');
	expect(formatSpeed(0, 'metric')).toBe('0.0 km/h');
});
