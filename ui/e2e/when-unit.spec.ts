import { expect, test } from '@playwright/test';
import { periodLabel, periodsOf } from '../src/lib/ride/history';
import { deviceZone, orUtc, updatedAgo } from '../src/lib/ride/when';
import { clock, when } from './kit-dates';

// How the app writes an instant and an age, without a browser page.

test('an instant is written as near as it lies: today, yesterday, this year, before', () => {
	const now = new Date(2026, 11, 24, 0, 30).getTime();
	const at = (...of: [number, number, number, number, number]) => when(new Date(...of).getTime(), now, deviceZone());
	expect(clock(new Date(2026, 11, 2, 8, 5).getTime(), deviceZone())).toBe('08:05');
	expect(at(2026, 11, 24, 0, 5)).toBe('00:05');
	expect(at(2026, 11, 23, 23, 50)).toBe('Yesterday 23:50');
	expect(at(2026, 11, 23, 0, 0)).toBe('Yesterday 00:00');
	expect(at(2026, 11, 22, 23, 59)).toBe('22 Dec, 23:59');
	expect(at(2026, 0, 1, 0, 0)).toBe('1 Jan, 00:00');
	expect(at(2025, 11, 31, 23, 59)).toBe('31 Dec 2025');
	expect(when(new Date(2025, 11, 31, 9, 37).getTime(), new Date(2026, 0, 1, 8, 0).getTime(), deviceZone())).toBe('Yesterday 09:37');
	// A phone whose clock ran ahead.
	expect(at(2027, 0, 2, 9, 37)).toBe('2 Jan 2027, 09:37');
});

test('a time of an earlier year keeps its clock while its day lies at most 30 days back', () => {
	const at = (month: number, day: number, h: number, min: number, now: Date) => when(new Date(2026, month, day, h, min).getTime(), now.getTime(), deviceZone());
	expect(at(11, 31, 9, 37, new Date(2027, 0, 2, 8, 0))).toBe('31 Dec 2026, 09:37');
	// 30 days are days of the calendar, not hours.
	expect(at(11, 31, 0, 0, new Date(2027, 0, 30, 23, 59))).toBe('31 Dec 2026, 00:00');
	expect(at(11, 31, 23, 59, new Date(2027, 0, 31, 0, 0))).toBe('31 Dec 2026');
	expect(at(11, 2, 9, 37, new Date(2027, 0, 1, 9, 37))).toBe('2 Dec 2026, 09:37');
	expect(at(11, 1, 9, 37, new Date(2027, 0, 1, 9, 37))).toBe('1 Dec 2026');
	expect(at(10, 22, 9, 37, new Date(2027, 0, 1, 9, 37))).toBe('22 Nov 2026');
});

test('the day and the clock are those of the zone it is asked for', () => {
	const at = (iso: string, now: string, zone: string) => when(Date.parse(iso), Date.parse(now), zone);
	expect(at('2026-12-23T07:05:00Z', '2026-12-24T00:30:00Z', 'UTC')).toBe('Yesterday 07:05');
	expect(at('2026-12-23T07:05:00Z', '2026-12-24T00:30:00Z', 'America/New_York')).toBe('02:05');
	expect(at('2027-01-01T03:00:00Z', '2027-01-30T12:00:00Z', 'UTC')).toBe('1 Jan, 03:00');
	expect(at('2027-01-01T03:00:00Z', '2027-01-31T04:59:00Z', 'America/New_York')).toBe('31 Dec 2026, 22:00');
	expect(at('2027-01-01T03:00:00Z', '2027-01-31T05:00:00Z', 'America/New_York')).toBe('31 Dec 2026');
});

test('without the device’s zone a time says that it is UTC, and a day without a time does not', () => {
	const at = (iso: string, zone?: string) => orUtc(when(Date.parse(iso), Date.parse('2026-12-24T12:00:00Z'), zone ?? 'UTC'), zone);
	expect(at('2026-12-24T07:05:00Z')).toBe('07:05 UTC');
	expect(at('2026-12-23T07:05:00Z')).toBe('Yesterday 07:05 UTC');
	expect(at('2026-12-02T07:05:00Z')).toBe('2 Dec, 07:05 UTC');
	expect(at('2025-11-22T07:05:00Z')).toBe('22 Nov 2025');
	expect(at('2026-12-24T07:05:00Z', 'America/New_York')).toBe('02:05');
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
