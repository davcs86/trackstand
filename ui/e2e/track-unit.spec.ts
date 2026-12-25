import { expect, test } from '@playwright/test';
import { fitTrack, legendOf } from '../src/lib/ride/track';

// The drawn track, without a browser (design § 7).
const box = { w: 360, h: 280 };
const pts = (n: number, f: (i: number) => { lat: number; lon: number; breakBefore?: boolean }) => [...Array(n).keys()].map(f);

test('no points give an empty path', () => {
	const t = fitTrack([], box);
	expect(t.d).toBe('');
	expect(t.scaleBar.px).toBe(0);
});

test('a line fits the box with a margin, north up', () => {
	const t = fitTrack(pts(3, (i) => ({ lat: 51 + i * 0.01, lon: 0 + i * 0.01 })), box);
	const nums = [...t.d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
	expect(nums).toHaveLength(3);
	for (const [x, y] of nums) {
		expect(x).toBeGreaterThanOrEqual(0);
		expect(x).toBeLessThanOrEqual(box.w);
		expect(y).toBeGreaterThanOrEqual(0);
		expect(y).toBeLessThanOrEqual(box.h);
	}
	// north is up: the northern end has the smaller y; east is right.
	expect(nums[2][1]).toBeLessThan(nums[0][1]);
	expect(nums[2][0]).toBeGreaterThan(nums[0][0]);
	expect(t.start).toEqual(nums[0]);
	expect(t.end).toEqual(nums[2]);
});

test('a point with a break starts a new subpath: no line crosses it', () => {
	const t = fitTrack(pts(6, (i) => ({ lat: 51 + i * 0.001, lon: i * 0.001, breakBefore: i === 3 })), box);
	expect(t.d.match(/M/g)).toHaveLength(2);
	expect(t.d.match(/L/g)).toHaveLength(4);
	expect(t.d).toMatch(/^M[\d. ]+ L[\d. ]+ L[\d. ]+ M[\d. ]+ L[\d. ]+ L[\d. ]+$/);
});

test('a stretch that was not recorded is a line of its own, from the point before it to the point after it', () => {
	const points = pts(6, (i) => ({ lat: 51 + i * 0.001, lon: i * 0.001 }));
	expect(fitTrack(points, box).gaps).toBe('');
	const t = fitTrack(points.map((p, i) => ({ ...p, unrecordedBefore: i === 3 })), box);
	expect(t.d).toMatch(/^M[\d. ]+ L[\d. ]+ L([\d. ]+) M([\d. ]+) L[\d. ]+ L[\d. ]+$/);
	const [, before, after] = /L([\d.]+ [\d.]+) M([\d.]+ [\d.]+)/.exec(t.d)!;
	expect(t.gaps).toBe(`M${before} L${after}`);
	// A shared ride's break hides something: nothing joins it, and nothing says where it is.
	const hidden = points.map((p, i) => ({ ...p, breakBefore: i === 3 }));
	expect(fitTrack(hidden, box).gaps).toBe('');
	expect(legendOf('ride', points)).toBe('Start: circle. End: square.');
	expect(legendOf('ride', points.map((p, i) => ({ ...p, unrecordedBefore: i === 3 })))).toBe('Start: circle. End: square. Dashed line: not recorded.');
	for (const of of ['rider', 'finished'] as const) expect(legendOf(of, hidden)).toBe(legendOf(of, points));
});

test('the sentence under a shared track says that its circle is the first point shown, not the start', () => {
	const points = pts(3, (i) => ({ lat: 51 + i * 0.001, lon: 0 }));
	expect(legendOf('rider', points)).toBe('Circle: the first point shown. Square: the rider, shown behind where they are.');
	expect(legendOf('finished', points)).toBe(
		'Circle: the first point shown. Square: the last point shown. The rider may hide the start and the end.'
	);
});

test('a lone point between breaks is a dot', () => {
	const t = fitTrack(
		[
			{ lat: 51, lon: 0 },
			{ lat: 51.001, lon: 0.001 },
			{ lat: 51.002, lon: 0.002, breakBefore: true },
			{ lat: 51.003, lon: 0.003, breakBefore: true }
		],
		box
	);
	expect(t.d.match(/M/g)).toHaveLength(3);
	expect(t.d.match(/h0/g)).toHaveLength(2);
});

test('one place has no extent but still draws, centred', () => {
	const t = fitTrack([{ lat: 51, lon: 0 }], box);
	expect(t.d).toBe(`M180 140h0`);
	expect(t.start).toEqual(t.end);
});

test('the scale bar is a round distance no wider than its share of the box, in the units asked for', () => {
	// 0.01 degrees of longitude at 51 N is about 700 m.
	const line = [{ lat: 51, lon: 0 }, { lat: 51, lon: 0.01 }];
	const metric = fitTrack(line, box);
	expect(metric.scaleBar.label).toMatch(/^(1|2|5)0* m$|^(1|2|5) km$/);
	expect(metric.scaleBar.px).toBeGreaterThan(0);
	expect(metric.scaleBar.px).toBeLessThanOrEqual(box.w * 0.3 + 1e-6);
	const imperial = fitTrack(line, box, 'imperial');
	expect(imperial.scaleBar.label).toMatch(/ ft$|^\d+ mi$/);
});

test('latitude is Mercator: the same angle spans more of a high-latitude box', () => {
	const equator = fitTrack([{ lat: 0, lon: 0 }, { lat: 0.01, lon: 0.01 }], box);
	const north = fitTrack([{ lat: 60, lon: 0 }, { lat: 60.01, lon: 0.01 }], box);
	// at 60 N a degree of latitude is taller than a degree of longitude is wide: the drawn line is steeper.
	const slope = (d: string) => {
		const [a, b] = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
		return Math.abs(b[1] - a[1]) / Math.abs(b[0] - a[0]);
	};
	expect(slope(equator.d)).toBeCloseTo(1, 1);
	expect(slope(north.d)).toBeGreaterThan(1.5);
});

test('a very long track fits without spreading its points into one call (WebKit takes at most 65 536 arguments)', () => {
	// More points than V8 takes as arguments either, so a spread fails here as it would on an iPhone.
	const n = 300_000;
	const t = fitTrack(pts(n, (i) => ({ lat: 51 + (i / n) * 0.1, lon: (i / n) * 0.1 })), box);
	expect(t.start[0]).toBeLessThan(t.end[0]);
	expect(t.start[1]).toBeGreaterThan(t.end[1]);
	expect(t.scaleBar.px).toBeGreaterThan(0);
});
