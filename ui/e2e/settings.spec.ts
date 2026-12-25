import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, person, signIn } from './env';
import { bigTextMisfits, fakeSensors, finishRide, makeRider, newRider, openForm } from './ride';
import { sharedRouteRide } from './share';

// The settings screens (design § 3, § 9): units, wheel, heart rate, auto-pause and sharing privacy under
// /settings. Sent in place (settings-in-place.spec.ts), and plain form posts with JavaScript off.
test.describe.configure({ mode: 'serial' });
const HEADERS = ownAddress('settings');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const newcomer = newRider();

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await makeRider(context, rider, true);
	await makeRider(context, newcomer, false);
	await context.close();
});

const saveIn = (page: Page, section: string) => page.locator(`form[action="?/${section}"]`).getByRole('button', { name: 'Save', exact: true }).click();

test('out-of-bound values are refused with the field’s own message, and nothing is saved', async ({ page }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');

	await page.getByLabel('Wheel size (mm)').fill('999');
	await saveIn(page, 'wheel');
	await expect(page.locator('#wheel_mm-error')).toHaveText('Enter a whole number from 1000 to 3000');
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('999');
	await expect(page.getByLabel('Wheel size (mm)')).toHaveAttribute('aria-invalid', 'true');

	await page.getByLabel('Maximum heart rate (bpm)').fill('99');
	await page.getByLabel('Zone 3 starts at (bpm)').fill('50');
	await saveIn(page, 'heart');
	await expect(page.locator('#max_hr-error')).toHaveText('Enter a whole number from 100 to 230');
	await expect(page.locator('#zone_floor_3-error')).toHaveText('Each zone must start above the one before');

	await page.getByLabel('Hide from the start (m)').fill('5001');
	await page.getByLabel('Hide before the end (m)').fill('-1');
	await page.getByLabel('A new link lasts (hours)').fill('25');
	await saveIn(page, 'privacy');
	await expect(page.locator('#start_hide_m-error')).toHaveText('Enter a whole number of metres from 0 to 5000');
	await expect(page.locator('#end_hide_m-error')).toHaveText('Enter a whole number of metres from 0 to 5000');
	await expect(page.locator('#link_expiry_h-error')).toHaveText('Enter a whole number of hours from 1 to 24');

	// Still the defaults: nothing was stored.
	const profile = (await (await page.request.get('/api/profile')).json()) as { wheel_mm: number; privacy: { start_hide_m: number } };
	expect(profile.wheel_mm).toBe(2000);
	expect(profile.privacy.start_hide_m).toBe(500);
});

test('every section saves with JavaScript off', async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS, javaScriptEnabled: false });
	const page = await context.newPage();
	await signIn(page, rider);
	await openForm(page, '/settings');

	await page.getByLabel('Wheel size (mm)').fill('2150');
	await saveIn(page, 'wheel');
	await expect(page.getByText('Saved.')).toBeVisible();
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2150');

	await page.getByLabel('Maximum heart rate (bpm)').fill('200');
	await page.getByRole('button', { name: 'Set from maximum heart rate' }).click();
	// Filled, not yet saved, and still editable.
	await expect(page.getByLabel('Zone 1 starts at (bpm)')).toHaveValue('100');
	await expect(page.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('180');
	await page.getByLabel('Zone 5 starts at (bpm)').fill('181');
	await saveIn(page, 'heart');
	await expect(page.getByText('Saved.')).toBeVisible();
	await expect(page.getByLabel('Maximum heart rate (bpm)')).toHaveValue('200');
	await expect(page.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('181');

	await page.getByRole('checkbox', { name: 'Pause automatically when stopped' }).uncheck();
	await saveIn(page, 'autopause');
	await expect(page.getByText('Saved.')).toBeVisible();
	await expect(page.getByRole('checkbox', { name: 'Pause automatically when stopped' })).not.toBeChecked();

	await page.getByLabel('Hide from the start (m)').fill('0');
	await page.getByLabel('Hide before the end (m)').fill('250');
	await page.getByLabel('A new link lasts (hours)').fill('6');
	await saveIn(page, 'privacy');
	await expect(page.getByText('Saved.')).toBeVisible();
	await expect(page.getByLabel('Hide from the start (m)')).toHaveValue('0');
	await expect(page.getByLabel('Hide before the end (m)')).toHaveValue('250');
	await expect(page.getByLabel('A new link lasts (hours)')).toHaveValue('6');
	await expect(page.getByText('A change of the two distances also counts for links you already sent.')).toBeVisible();
	await expect(page.getByText('A change of the hours counts only for new links.')).toBeVisible();

	const profile = (await (await context.request.get('/api/profile')).json()) as {
		wheel_mm: number;
		wheel_confirmed: boolean;
		max_hr: number;
		zone_floors: number[];
		auto_pause: boolean;
		privacy: { start_hide_m?: number; end_hide_m: number; link_expiry_h: number };
	};
	expect(profile).toMatchObject({ wheel_mm: 2150, wheel_confirmed: true, max_hr: 200, zone_floors: [100, 120, 140, 160, 181] });
	expect(profile.auto_pause ?? false).toBe(false);
	expect(profile.privacy).toMatchObject({ end_hide_m: 250, link_expiry_h: 6 });
	await context.close();
});

test('changing units converts the distance cue interval and keeps its meaning', async ({ page }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	await page.getByRole('checkbox', { name: 'Distance', exact: true }).check();
	await page.getByLabel('Distance: every (kilometres)').fill('10');
	await saveIn(page, 'cues');
	await expect(page.getByText('Spoken cues saved')).toBeVisible();

	await page.getByRole('radio', { name: 'Imperial' }).check();
	await saveIn(page, 'units');
	await expect(page.getByText('Units saved')).toBeVisible();
	await expect(page.getByLabel('Distance: every (miles)')).toHaveValue('6');

	await page.getByRole('radio', { name: 'Metric' }).check();
	await saveIn(page, 'units');
	await expect(page.getByLabel('Distance: every (kilometres)')).toHaveValue('10');
});

test('text at 200 %: nothing on Settings is wider than the phone or runs over a control', async ({ page }) => {
	await signIn(page, rider);
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await openForm(page, '/settings');
		for (const cue of ['Distance', 'Time', 'Speak my figures']) await page.getByRole('checkbox', { name: cue, exact: true }).check();
		expect.soft(await bigTextMisfits(page), `${width} px`).toEqual([]);
	}
});

test('text at 200 %: Account is no wider than the phone', async ({ page }) => {
	await signIn(page, rider);
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto('/account');
		await expect(page.getByRole('link', { name: 'Open Settings', exact: true })).toBeVisible();
		expect.soft(await bigTextMisfits(page), `${width} px`).toEqual([]);
	}
});

test('text at 200 %: the tyre of the wheel size has all its words', async ({ page }) => {
	await signIn(page, newcomer);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Static/ }).check();
	await page.getByRole('button', { name: 'Change', exact: true }).click();
	const tyre = page.getByRole('dialog', { name: 'Wheel size' }).getByLabel('Tyre');
	await expect(tyre).toHaveCSS('height', '48px');
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		expect.soft(await bigTextMisfits(page, '[role=dialog]'), `${width} px`).toEqual([]);
		// A select hides its lines from the page: its label may wrap, and each word has room on a line.
		await expect.soft(tyre).toHaveCSS('white-space', 'normal');
		const short = await tyre.evaluate((el: HTMLSelectElement) => {
			const { fontWeight, fontSize, fontFamily, paddingLeft, paddingRight } = getComputedStyle(el);
			const pen = document.createElement('canvas').getContext('2d')!;
			pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
			const room = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
			return el.selectedOptions[0].text.split(' ').filter((word) => pen.measureText(word).width > room);
		});
		expect.soft(short, `${width} px`).toEqual([]);
	}
});

test('saving the wheel size in Settings lets a static ride start', async ({ page }) => {
	await signIn(page, newcomer);
	const start = page.getByRole('button', { name: 'Start', exact: true });
	const question = page.getByRole('button', { name: 'Use this', exact: true });
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Static/ }).check();
	await expect(question).toBeVisible();
	await expect(start).toBeDisabled();

	await openForm(page, '/settings');
	await page.getByLabel('Wheel size (mm)').fill('2105');
	await saveIn(page, 'wheel');
	await expect(page.getByText('Wheel saved')).toBeVisible();

	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Static/ }).check();
	await expect(start).toBeEnabled();
	await expect(question).toHaveCount(0);
});

test('a privacy change shows on a live share at its next refresh', async ({ browser, page }) => {
	test.setTimeout(60_000);
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, true);
	const viewer = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	const points = async () => {
		const res = await viewer.request.get(`/share?t=${token}`, { headers: { accept: 'application/json' } });
		expect(res.status()).toBe(200);
		return ((await res.json()) as { track: unknown[] }).track.length;
	};
	// A second save's toast replaces the first one's: the answer says which save is done.
	const savePrivacy = async () => {
		const answer = page.waitForResponse((r) => r.url().includes('?/privacy'));
		await saveIn(page, 'privacy');
		expect(((await (await answer).json()) as { type: string }).type).toBe('success');
		await expect(page.getByText('Sharing privacy saved').last()).toBeVisible();
	};
	const nothingHidden = await (async () => {
		await openForm(page, '/settings');
		await expect(page.getByText('Up to twice the distance is hidden, so that a gap in the line doesn’t point to the place.')).toBeVisible();
		await page.getByLabel('Hide from the start (m)').fill('0');
		await page.getByLabel('Hide before the end (m)').fill('0');
		await savePrivacy();
		return points();
	})();
	expect(nothingHidden).toBeGreaterThan(50);

	// A distance hides up to twice as much: of the 1950 m, 500 m and more stay drawn.
	await page.getByLabel('Hide from the start (m)').fill('600');
	await page.getByLabel('Hide before the end (m)').fill('500');
	await savePrivacy();
	const tightened = await points();
	expect(tightened).toBeLessThan(nothingHidden - 30);
	expect(tightened).toBeGreaterThan(0);

	await page.getByLabel('Hide from the start (m)').fill('5000');
	await savePrivacy();
	expect(await points()).toBe(0);
	await viewer.close();
});

test('Account still leads to Sharing privacy, and the sheet that makes a link does too', async ({ browser, page, context }) => {
	const field = (p: Page) => p.getByLabel('Hide from the start (m)');
	await signIn(page, rider);
	await page.goto('/account');
	const card = page.locator('[data-account-section="privacy"]');
	await expect(card.getByText('Sharing privacy is in Settings now.')).toBeVisible();
	// The card of the version before, on a page that was open at the deploy, reads these: goes with the section's load.
	const data = await (await page.request.get('/account/__data.json')).text();
	for (const field of ['version', 'startHideM', 'endHideM', 'linkExpiryH']) expect(data).toContain(`"${field}":`);
	await card.getByRole('link', { name: 'Open Settings', exact: true }).click();
	await expect(page).toHaveURL('/settings#sharing-privacy');
	await expect(field(page)).toBeInViewport();

	await fakeSensors(context, { wheelRevsPerS: 4 });
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.getByRole('button', { name: 'Share this ride', exact: true }).click();
	await page.getByRole('radio', { name: 'Figures and the track on a map' }).check();
	await page.getByRole('link', { name: 'Sharing privacy in Settings', exact: true }).click();
	await expect(page).toHaveURL('/settings#sharing-privacy');
	await expect(field(page)).toBeInViewport();
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await finishRide(page);

	const noScript = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS, javaScriptEnabled: false });
	const plain = await noScript.newPage();
	await signIn(plain, rider);
	await plain.goto('/account');
	await plain.getByRole('link', { name: 'Open Settings', exact: true }).click();
	await expect(field(plain)).toBeVisible();
	await noScript.close();
});

test('sharing privacy is for people who can share: an administrator does not see it', async ({ page }) => {
	await signIn(page, person);
	await openForm(page, '/account');
	await expect(page.getByRole('heading', { name: 'Sharing privacy' })).toHaveCount(0);
	const res = await page.request.post('/settings?/privacy', { headers: { origin, 'x-sveltekit-action': 'true' }, form: { start_hide_m: '1', end_hide_m: '1', link_expiry_h: '1', version: '' } });
	expect(res.status()).toBe(404);
});

test('Settings without the permission to share have no Sharing privacy card', async ({ page }) => {
	await signIn(page, rider);
	await openForm(page, '/history');
	// No role of today has the one without the other: the server's answer to such a person, without the card's values.
	await page.route('**/settings/__data.json*', async (route) => {
		const response = await route.fetch();
		const body = (await response.json()) as { nodes: ({ data?: Record<string, number>[] } | null)[] };
		const own = body.nodes.find((n) => n?.data?.[0] && 'privacy' in n.data[0])!;
		own.data![0].privacy = -1; // devalue's undefined
		await route.fulfill({ response, json: body });
	});
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true }).click();
	await expect(page.getByRole('heading', { level: 2, name: 'Spoken cues' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Sharing privacy' })).toHaveCount(0);
});

const STALE = 'Your settings were changed on another device. Check this card and save again.';

test('a wheel save from an older copy is refused and the settings changed elsewhere are shown', async ({ page, context }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	const other = await context.newPage();
	await openForm(other, '/settings');
	await other.getByLabel('Wheel size (mm)').fill('2111');
	await saveIn(other, 'wheel');
	await expect(other.getByText('Wheel saved')).toBeVisible();
	// This page still holds the copy from before.
	await page.getByLabel('Wheel size (mm)').fill('2222');
	await saveIn(page, 'wheel');
	await expect(page.getByText(STALE)).toBeVisible();
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2111');
	await other.close();
});

test('a privacy save from an older copy is refused and the settings changed elsewhere are shown', async ({ page, context }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	const other = await context.newPage();
	await openForm(other, '/settings');
	await other.getByLabel('A new link lasts (hours)').fill('3');
	await saveIn(other, 'privacy');
	await expect(other.getByText('Sharing privacy saved')).toBeVisible();
	await page.getByLabel('A new link lasts (hours)').fill('9');
	await saveIn(page, 'privacy');
	await expect(page.getByText(STALE)).toBeVisible();
	await expect(page.getByLabel('A new link lasts (hours)')).toHaveValue('3');
	await other.close();
});
