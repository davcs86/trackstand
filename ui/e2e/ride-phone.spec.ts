import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, person, signIn } from './env';
import { fakeSensors, makeRider, newRider, onDevice, seconds, signOut, status, workerActive } from './ride';

// A ride on a phone, upright and turned: one line, the tiles, and Pause and Finish, which are always in view. What the
// shell had is in Menu, and the ride goes on behind every page and every error.
test.describe.configure({ mode: 'serial' });
const HEADERS = ownAddress('ride-phone');
test.use({ extraHTTPHeaders: HEADERS, viewport: { width: 390, height: 844 } });

const rider = newRider();
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 };

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await makeRider(context, rider, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const menu = (page: Page) => page.getByRole('dialog', { name: 'Menu' });
const primary = (page: Page) => page.getByRole('navigation', { name: 'Primary' });
const mark = (page: Page) => page.evaluate(() => void ((window as { __same?: boolean }).__same = true));
const same = (page: Page) => page.evaluate(() => (window as { __same?: boolean }).__same === true);

async function ride(page: Page, context: BrowserContext, kind?: 'Route') {
	await context.grantPermissions(['geolocation']);
	await fakeSensors(context, FAKES);
	await signIn(page, rider);
	await workerActive(page);
	await page.goto('/ride');
	if (kind) await page.getByRole('radio', { name: kind }).check();
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await mark(page);
}

async function finish(page: Page) {
	await button(page, 'Finish').click();
	const ask = page.getByRole('alertdialog', { name: 'Finish this ride?' });
	await ask.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(button(page, 'Start a new ride')).toBeVisible();
}

/** The recording goes on: the phone keeps more seconds of it. */
async function goesOn(page: Page) {
	const before = (await onDevice(page)).samples.length;
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(before + 1);
	expect(await same(page)).toBe(true);
}

const SIZES = [
	[390, 844],
	[360, 640],
	[320, 571],
	[844, 390],
	[667, 375],
	[568, 320]
] as const;

for (const kind of [undefined, 'Route'] as const)
	test(`${kind ?? 'Static'}: Pause and Finish are 56 px and in view on every phone, and only the tiles scroll`, async ({ page, context }) => {
		await ride(page, context, kind);
		for (const [width, height] of SIZES) {
			await page.setViewportSize({ width, height });
			const at = `${width} by ${height}`;
			await expect(primary(page).filter({ visible: true }), at).toHaveCount(0);
			for (const name of ['Pause', 'Finish']) {
				const box = (await button(page, name).boundingBox())!;
				expect(box.height, at).toBeGreaterThanOrEqual(56);
				expect(box.y + box.height, at).toBeLessThanOrEqual(height);
				expect(box.y, at).toBeGreaterThanOrEqual(0);
			}
			for (const name of ['Pause', 'Finish', 'Menu']) await expect(button(page, name), at).toBeInViewport({ ratio: 1 });
			// One line: the heading and Menu stand beside each other.
			const [title, more] = [(await heading(page, 'Recording').boundingBox())!, (await button(page, 'Menu').boundingBox())!];
			expect(Math.abs(title.y + title.height / 2 - (more.y + more.height / 2)), at).toBeLessThanOrEqual(2);
			// The page itself does not scroll, in either direction.
			expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight].map((n) => Math.max(0, n))), at).toEqual([0, 0]);
			const tiles = await page.getByRole('region', { name: 'Dashboard' }).locator('dl > div').evaluateAll((all) =>
				all.map((t) => ({ y: Math.round(t.getBoundingClientRect().top), h: t.getBoundingClientRect().height }))
			);
			expect(Math.min(...tiles.map((t) => t.h)), at).toBeGreaterThanOrEqual(88);
			// Every number fits its tile on one line.
			expect(
				await page.locator('dd > span.tabular-nums').evaluateAll((all) => all.filter((f) => f.scrollWidth > f.clientWidth).map((f) => f.textContent)),
				at
			).toEqual([]);
		}
		// Turned, four columns; upright, two.
		const columns = () =>
			page.locator('section[aria-label="Dashboard"] dl').evaluate((dl) => getComputedStyle(dl).gridTemplateColumns.split(' ').length);
		await page.setViewportSize({ width: 844, height: 390 });
		expect(await columns()).toBe(4);
		await page.setViewportSize({ width: 390, height: 844 });
		expect(await columns()).toBe(2);
		// Its shell is back on a wide window.
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(primary(page).filter({ visible: true })).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await goesOn(page);
		await finish(page);
		await expect(primary(page).filter({ visible: true })).toBeVisible();
	});

test('the figures are readable at arm’s length: 40 px in a small tile, more in a larger one, labels 15 px', async ({ page, context }) => {
	await ride(page, context);
	const size = (text: RegExp) =>
		page.locator('dd > span.tabular-nums').filter({ hasText: text }).first().evaluate((f) => parseFloat(getComputedStyle(f).fontSize));
	const time = await size(/^\d:\d\d:\d\d$/);
	expect(time).toBeGreaterThanOrEqual(38);
	expect(time).toBeLessThanOrEqual(48);
	const label = await page.locator('dt').first().evaluate((f) => parseFloat(getComputedStyle(f).fontSize));
	expect(label).toBe(15);
	await page.setViewportSize({ width: 320, height: 571 });
	expect(await size(/^\d:\d\d:\d\d$/)).toBeGreaterThanOrEqual(28);
	await page.setViewportSize({ width: 390, height: 844 });
	await finish(page);
});

test('Menu holds what the ride needs less often; the ride goes on under it and on the pages it leads to', async ({ page, context }) => {
	await ride(page, context, 'Route');
	await button(page, 'Menu').click();
	await expect(menu(page).getByText('Fake heart rate: Connected')).toBeVisible();
	await expect(menu(page).getByText(/^GPS:/)).toBeVisible();
	await menu(page).getByRole('button', { name: 'Mute cues' }).click();
	await expect(menu(page).getByRole('button', { name: 'Mute cues' })).toHaveAttribute('aria-pressed', 'true');

	// Share takes the Menu's place, and keeps a new link when the phone is turned and until Done.
	await menu(page).getByRole('button', { name: 'Share this ride' }).click();
	await expect(menu(page)).toHaveCount(0);
	const sheet = page.getByRole('dialog', { name: 'Share this ride' });
	await sheet.getByRole('button', { name: 'Create link' }).click();
	const link = (await page.locator('[data-share-link]').textContent())!;
	await page.setViewportSize({ width: 844, height: 390 });
	await expect(page.locator('[data-share-link]')).toHaveText(link);
	await page.setViewportSize({ width: 390, height: 844 });
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(sheet).toHaveCount(0);
	await button(page, 'Menu').click();
	await expect(menu(page).getByText('1 live link')).toBeVisible();

	for (const name of ['History', 'On this phone', 'Settings']) {
		if (!(await menu(page).isVisible())) await button(page, 'Menu').click();
		await expect(menu(page).getByRole('heading', { name: 'The ride goes on' })).toBeVisible();
		await menu(page).getByRole('link', { name, exact: true }).click();
		await expect(heading(page, name)).toBeVisible();
		await goesOn(page);
		await primary(page).filter({ visible: true }).getByRole('link', { name: 'Ride', exact: true }).click();
		await expect(heading(page, 'Recording')).toBeVisible();
		await expect(primary(page).filter({ visible: true })).toHaveCount(0);
	}
	await finish(page);
});

test('the sync status is an icon with its words for a screen reader, and opens the sheet, also after a sign-out', async ({ page, context }) => {
	await page.clock.install();
	await ride(page, context);
	const icon = status(page, /^(Synced|\d+ waiting)$/);
	await expect(icon).toBeVisible();
	const box = (await icon.boundingBox())!;
	expect([Math.round(box.width), Math.round(box.height)]).toEqual([48, 48]);
	await icon.click();
	const sheet = page.getByRole('dialog', { name: 'Sync' });
	await expect(sheet).toBeVisible();
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	await expect(heading(page, 'Recording')).toBeVisible();

	await signOut(page.request);
	// The first part of the ride is uploaded at 60 s, and refused.
	await seconds(page, 61);
	const again = button(page, 'Sign in to sync');
	await expect(again).toBeVisible();
	await again.click();
	await expect(sheet.getByText('Sign in after your ride. It’s saved on this phone.', { exact: true })).toBeVisible();
	await expect(page.locator('a[href^="/login"]')).toHaveCount(0);
	await sheet.getByRole('button', { name: 'Done' }).click();
	await goesOn(page);
	await finish(page);
	await expect(page.getByText('Saved on this phone.')).toBeVisible();
});

test('a page that fails during a ride says that the ride goes on, and leads back to it', async ({ page, context }) => {
	await ride(page, context);
	const lead = async (name: string) => {
		await button(page, 'Menu').click();
		await menu(page).getByRole('link', { name, exact: true }).click();
	};
	await context.setOffline(true);
	for (const name of ['History', 'Settings']) {
		await lead(name);
		await expect(heading(page, 'No connection')).toBeVisible();
		await expect(page.getByText('Your ride goes on.', { exact: true })).toBeVisible();
		await expect(page.getByRole('link')).toHaveText(['Back to the ride']);
		await goesOn(page);
		await page.getByRole('link', { name: 'Back to the ride' }).click();
		await expect(heading(page, 'Recording')).toBeVisible();
	}
	await context.setOffline(false);
	// A dead signal: the phone still says that it has a connection.
	await page.route('**/history/__data.json*', (route) => route.abort('failed'));
	await lead('History');
	await expect(heading(page, 'Something went wrong')).toBeVisible();
	await page.getByRole('link', { name: 'Back to the ride' }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await goesOn(page);
	await finish(page);
});

for (const theme of ['light', 'dark'] as const)
	test(`the ride on a phone and its Menu pass axe in ${theme}`, async ({ page, context }) => {
		await context.addCookies([{ name: 'tenantkit_theme', value: theme, url: origin }]);
		await page.emulateMedia({ colorScheme: theme });
		await ride(page, context, 'Route');
		const axe = async (where: string) => expect.soft((await new AxeBuilder({ page }).analyze()).violations, where).toEqual([]);
		for (const [width, height] of [[390, 844], [844, 390]]) {
			await page.setViewportSize({ width, height });
			await axe(`riding at ${width} by ${height}`);
			await button(page, 'Pause').click();
			await expect(heading(page, 'Paused')).toBeVisible();
			await axe(`paused at ${width} by ${height}`);
			await page.waitForTimeout(800); // The buttons take no tap just after they changed.
			await button(page, 'Resume').click();
			await button(page, 'Menu').click();
			await expect(menu(page)).toBeVisible();
			await axe(`Menu at ${width} by ${height}`);
			await page.keyboard.press('Escape');
			await expect(menu(page)).toHaveCount(0);
		}
		await finish(page);
	});

test('a person who does not record rides is told so, and led to Users', async ({ page }) => {
	await signIn(page, person);
	await expect(page).toHaveURL('/admin/users');
	await page.goto('/ride');
	await expect(page.getByText('Recording is for riders', { exact: true })).toBeVisible();
	await expect(button(page, 'Start')).toHaveCount(0);
	await expect(page.getByRole('main').getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/users');
	for (const name of ['Ride', 'History', 'Settings', 'On this phone'])
		await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
});
