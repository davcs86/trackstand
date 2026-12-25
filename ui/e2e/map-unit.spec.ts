import { expect, test } from '@playwright/test';
import { DEFAULT_TILE_URL, gapsOf, segmentsOf, tileUrlFrom } from '../src/lib/ride/map';

// The tile URL setting (design § 7): unset is the default, empty turns maps off, anything that is not a tile template is off too.
test('unset is the default; empty and blank turn maps off', () => {
	expect(tileUrlFrom(undefined)).toBe(DEFAULT_TILE_URL);
	expect(tileUrlFrom('')).toBe('');
	expect(tileUrlFrom('   ')).toBe('');
});

test('a template with {z}, {x} and {y} over http(s) is kept; anything else is off', () => {
	expect(tileUrlFrom('https://tiles.test/{z}/{x}/{y}.png')).toBe('https://tiles.test/{z}/{x}/{y}.png');
	expect(tileUrlFrom(' https://tiles.test/{z}/{x}/{y}.png ')).toBe('https://tiles.test/{z}/{x}/{y}.png');
	expect(tileUrlFrom('https://tiles.test/tile.png')).toBe('');
	expect(tileUrlFrom('javascript:{z}{x}{y}')).toBe('');
	expect(tileUrlFrom('//tiles.test/{z}/{x}/{y}.png')).toBe('');
});

test('a point with breakBefore starts a new segment, so no line crosses a break', () => {
	expect(segmentsOf([])).toEqual([]);
	expect(
		segmentsOf([
			{ lat: 1, lon: 1 },
			{ lat: 2, lon: 2 },
			{ lat: 3, lon: 3, breakBefore: true },
			{ lat: 4, lon: 4 }
		])
	).toEqual([
		[
			[1, 1],
			[2, 2]
		],
		[
			[3, 3],
			[4, 4]
		]
	]);
});

test('a stretch that was not recorded ends a segment and is a pair of its own; a hidden one is no pair', () => {
	const points = [
		{ lat: 1, lon: 1 },
		{ lat: 2, lon: 2 },
		{ lat: 3, lon: 3, unrecordedBefore: true },
		{ lat: 4, lon: 4, breakBefore: true }
	];
	expect(segmentsOf(points)).toEqual([
		[
			[1, 1],
			[2, 2]
		],
		[[3, 3]],
		[[4, 4]]
	]);
	expect(gapsOf(points)).toEqual([
		[
			[2, 2],
			[3, 3]
		]
	]);
	expect(gapsOf([])).toEqual([]);
});
