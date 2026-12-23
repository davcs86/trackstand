import { expect, test } from '@playwright/test';
import { periodLabel, periodsOf } from '../src/lib/ride/history';
import { clockTime, updatedAgo, when } from '../src/lib/ride/when';

// How the app writes an instant and an age, without a browser page.

test('an instant is written in the device\'s zone, with two digits for the time', () => {
	const at = new Date(2026, 11, 2, 8, 5).getTime();
	expect(clockTime(at)).toBe('08:05');
	expect(when(at)).toBe('2 Dec 2026, 08:05');
	expect(when(Date.UTC(2026, 11, 2, 7, 5), 'UTC')).toBe('2 Dec 2026, 07:05 UTC');
});

test('the totals\' periods are ISO weeks and months in UTC, with a year only when it is another', () => {
	const at = (iso: string) => periodsOf(Date.parse(iso));
	expect(at('2026-12-23T10:00:00Z')).toEqual({ week: '2026-W52', month: '2026-12' });
	expect(at('2026-12-20T23:59:59Z').week).toBe('2026-W51');
	// 1 January 2027 is a Friday: it lies in the last week of 2026.
	expect(at('2027-01-01T00:00:00Z')).toEqual({ week: '2026-W53', month: '2027-01' });
	expect(at('2024-12-30T12:00:00Z').week).toBe('2025-W01');
	const now = at('2027-01-01T00:00:00Z');
	expect(['2026-W53', '2025-W02', '2027-01', '2026-12'].map((p) => periodLabel(p, now))).toEqual([
		'Week 53',
		'Week 2, 2025',
		'January',
		'December 2026'
	]);
});

test('an age is "just now" under ten seconds, then seconds, then minutes', () => {
	const words = (s: number) => updatedAgo(s * 1000);
	expect([0, 9.9, 10, 40, 59.9, 60, 119, 120, 5400].map(words)).toEqual([
		'Updated just now',
		'Updated just now',
		'Updated 10 seconds ago',
		'Updated 40 seconds ago',
		'Updated 59 seconds ago',
		'Updated 1 minute ago',
		'Updated 1 minute ago',
		'Updated 2 minutes ago',
		'Updated 90 minutes ago'
	]);
});
