import { expect, test, type Locator, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { makeRider, newRider, seedRide, type SeedSample } from './ride';

// TS-107: the text drawn in a chart and in the drawn track is at least 12 px on the screen, whatever the picture is
// scaled to, and no label covers another or is cut off; also with text at 200 %.
test.use({ extraHTTPHeaders: ownAddress('figure-text') });

const rider = newRider();
const WIDTHS = [320, 360, 390, 768, 1280];
const METRICS = ['Speed', 'Heart rate', 'Cadence', 'Power'];

/** 1 h 40 min outdoors with every sensor: the longest labels of the time axis. */
const samples: SeedSample[] = [...Array(200).keys()].map((i) => ({
	t_ms: i * 30_000,
	lat: 51.5 + i * 0.0002,
	lon: -0.12 + i * 0.0003,
	speed: 4 + (i % 40) / 10,
	distance: i * 180,
	hr: 100 + (i % 90),
	cadence: 60 + (i % 50),
	power: 90 + ((i * 7) % 400)
}));

let routeId = '';

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('figure-text'), javaScriptEnabled: true });
	await makeRider(context, rider, true);
	const page = await context.newPage();
	await signIn(page, rider);
	routeId = await seedRide(page.request, { kind: 'RIDE_KIND_ROUTE', startedAt: '2026-12-14T10:00:00Z', name: 'Long loop', samples });
	await context.close();
});

// The drawn line stays where no tile loads; the real tile server is never called (design § 7).
test.beforeEach(({ page }) => page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 404 })));

type Text = { text: string; px: number; box: { left: number; right: number; top: number; bottom: number } };

/** Every visible text of scope: its size on the screen, and its box, at the document's own coordinates. */
const texts = (scope: Locator): Promise<Text[]> =>
	scope.evaluate((root) => {
		const found: Text[] = [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const el = node.parentElement!;
			if (!node.textContent!.trim() || !el.checkVisibility({ visibilityProperty: true }) || el.closest('.sr-only')) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			const { left, right, top, bottom } = range.getBoundingClientRect();
			// A picture with a viewBox scales its text with it.
			const scale = el instanceof SVGGraphicsElement ? el.getScreenCTM()!.a : 1;
			found.push({
				text: node.textContent!.trim(),
				px: parseFloat(getComputedStyle(el).fontSize) * scale,
				box: { left, right, top: top + scrollY, bottom: bottom + scrollY }
			});
		}
		return found;
	});

/** Text of at least 12 px, inside `within`, and no two on top of each other. */
async function expectReadable(scope: Locator, within: Locator, at: string) {
	const found = await texts(scope);
	const frame = await within.evaluate((el) => {
		const { left, right, top, bottom } = el.getBoundingClientRect();
		return { left, right, top: top + scrollY, bottom: bottom + scrollY };
	});
	const faults: string[] = [];
	for (const [i, { text, px, box }] of found.entries()) {
		if (px < 11.99) faults.push(`"${text}" is ${px.toFixed(1)} px`);
		if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5 || box.top < frame.top - 0.5 || box.bottom > frame.bottom + 0.5)
			faults.push(`"${text}" is cut off`);
		for (const other of found.slice(i + 1)) {
			const over = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
			const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
			if (over > 0.5 && down > 0.5) faults.push(`"${text}" covers "${other.text}"`);
		}
	}
	expect.soft(faults, at).toEqual([]);
}

const picture = (page: Page, name: string) => page.getByRole('img', { name, exact: true });
/** Doubled as the kit's own layout test has it (targets.spec.ts). */
const textSize = (page: Page, percent: number) => page.evaluate((p) => void (document.documentElement.style.fontSize = `${p}%`), percent);

/** The marks drawn on a track (north, the scale), which stay inside the picture; the legend stands below it. */
async function expectMarks(track: Locator, at: string) {
	const legend = track.locator('xpath=following-sibling::p[1]');
	await expectReadable(legend, legend, `the legend ${at}`);
	await expectReadable(track, track, `the track ${at}`);
	return (await texts(track)).map((t) => t.text);
}

async function expectRidePage(page: Page, at: string) {
	for (const metric of METRICS) {
		const chart = picture(page, `${metric} over time`).locator('xpath=ancestor::*[@data-slot="card-content"]');
		await expectReadable(chart, chart, `${metric} ${at}`);
	}
	expect.soft(await expectMarks(picture(page, 'Track of the ride, north up'), `at ${at}`), at).toEqual(['N ↑', expect.stringMatching(/^\d+ k?m$/)]);
	expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${at}: sideways scroll`).toBeLessThanOrEqual(0);
}

for (const percent of [100, 200])
	test(`the charts and the drawn track of a ride are readable at every width, text at ${percent} %`, async ({ page }) => {
		await signIn(page, rider);
		await page.goto(`/history/${routeId}`);
		await expect(page.getByText('The map couldn’t load.')).toBeVisible();
		await textSize(page, percent);
		for (const width of WIDTHS) {
			await page.setViewportSize({ width, height: 844 });
			await expectRidePage(page, `${width} px`);
		}
	});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('the page as the server renders it is as readable', async ({ page }) => {
		await signIn(page, rider);
		for (const percent of [100, 200])
			for (const width of WIDTHS) {
				await page.setViewportSize({ width, height: 844 });
				await page.goto(`/history/${routeId}`);
				await textSize(page, percent);
				await expectRidePage(page, `${width} px, text at ${percent} %`);
			}
	});
});

test('a track tile shows north and the scale where they fit, and is never cut off', async ({ page }) => {
	await signIn(page, rider);
	await page.goto('/dashboard/edit?kind=route');
	const track = picture(page, 'Track so far, north up');
	await expect(track).toBeVisible();
	await page.getByRole('button', { name: /^Tile \d+ of page 1: Track$/ }).click();
	const change = page.getByRole('group', { name: /^Change / });
	for (const size of ['Small', 'Wide', 'Large']) {
		await change.getByRole('group', { name: 'Size of Track' }).getByText(size, { exact: true }).click();
		for (const percent of [100, 200]) {
			await textSize(page, percent);
			for (const width of WIDTHS) {
				await page.setViewportSize({ width, height: 844 });
				const marks = await expectMarks(track, `${size} at ${width} px, text at ${percent} %`);
				if (size === 'Small' && width < 768) expect.soft(marks, `${size} at ${width} px`).toEqual([]);
				// The picture's own limit (TrackLine.svelte): 6rem, and never less than 180 px.
				const room = await track.evaluate(
					(el) => el.getBoundingClientRect().width >= Math.max(6 * parseFloat(getComputedStyle(document.documentElement).fontSize), 180)
				);
				expect.soft(marks, `${size} at ${width} px, text at ${percent} %`).toHaveLength(room ? 2 : 0);
			}
		}
		await textSize(page, 100);
	}
});
