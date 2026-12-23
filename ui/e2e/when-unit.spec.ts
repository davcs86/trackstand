import { expect, test } from '@playwright/test';
import { clockTime, updatedAgo, when } from '../src/lib/ride/when';

// How the app writes an instant and an age, without a browser page.

test('an instant is written in the device\'s zone, with two digits for the time', () => {
	const at = new Date(2026, 11, 2, 8, 5).getTime();
	expect(clockTime(at)).toBe('08:05');
	expect(when(at)).toBe('2 Dec 2026, 08:05');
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
