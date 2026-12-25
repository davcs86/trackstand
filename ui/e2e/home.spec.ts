import { expect, test, type Page } from '@playwright/test';
import { member, openUserRow, origin, ownAddress, person, signIn } from './env';
import { fakeSensors, makeRider, newRider, onDevice, signOut, status, workerActive } from './ride';

// Home leads each person to their work, and the navigation offers what they may use, with an icon each.
const HEADERS = ownAddress('home');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const former = newRider();
const primary = (page: Page) => page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
/** The names in the navigation, in order, without the brand. */
const entries = async (page: Page) =>
	(await primary(page).getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => t !== 'trackstand');

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS, javaScriptEnabled: true });
	await makeRider(context, rider, true);
	await makeRider(context, former, true);
	await context.close();
});

test('a rider starts on Ride: the tabs are Ride, History and Settings, and More holds the rest in one order', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page, rider);
	await expect(page).toHaveURL('/ride');
	await page.goto('/');
	await expect(page).toHaveURL('/ride');
	await expect.poll(() => entries(page)).toEqual(['Ride', 'History', 'Settings']);
	await expect(primary(page).getByRole('link', { name: 'Ride' })).toHaveAttribute('aria-current', 'page');
	for (const tab of await primary(page).getByRole('link').all()) await expect(tab.locator('svg')).toBeVisible();
	await primary(page).getByRole('button', { name: 'More' }).click();
	const more = page.getByRole('dialog', { name: 'More' });
	await expect(more.locator('[data-label]')).toHaveText(['On this phone', 'Account', 'Change theme', 'Sign out']);
	for (const row of await more.getByRole('listitem').all()) await expect(row.locator('svg').first()).toBeVisible();
	await page.keyboard.press('Escape');
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect.poll(() => entries(page)).toEqual(['Ride', 'History', 'Settings', 'On this phone', 'Account']);
});

test('a person who only administers starts on Users, one without a role on Account, and neither is offered a ride', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await signIn(page, person);
	await expect(page).toHaveURL('/admin/users');
	await expect.poll(() => entries(page)).toEqual(['Users', 'Account', 'Roles']);
	await page.context().clearCookies();
	await signIn(page, member);
	await expect(page).toHaveURL('/account');
	await expect.poll(() => entries(page)).toEqual(['Account']);
});

test('a role says what it allows, on Roles and where it is given', async ({ page }) => {
	const says = { rider: 'Records and shares their own rides, and sees nobody else’s', admin: 'Manages people and sees nobody’s rides' };
	await signIn(page, person);
	await page.goto('/admin/roles');
	for (const line of Object.values(says)) await expect(page.getByText(line, { exact: true })).toBeVisible();
	await page.goto('/admin/users/new');
	for (const [role, line] of Object.entries(says))
		await expect(page.getByRole('checkbox', { name: role, exact: true })).toHaveAccessibleDescription(line);
});

test('the installed app opens on Ride and stays the same app', async ({ page }) => {
	const res = await page.request.get('/manifest.webmanifest');
	expect(await res.json()).toMatchObject({ start_url: '/ride', id: '/' });
});

test('a ride on the phone keeps Ride and On this phone in reach of somebody who is no longer a rider', async ({ page, context, browser }) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 1280, height: 800 });
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, former);
	await workerActive(page);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);

	const admin = await (await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS })).newPage();
	await signIn(admin, person);
	await admin.goto('/admin/users');
	await openUserRow(admin, former.username);
	await admin.getByRole('button', { name: `Edit roles for ${former.username}`, exact: true }).click();
	const role = admin.getByRole('dialog', { name: `Roles for ${former.username}` }).getByRole('checkbox', { name: 'rider', exact: true });
	await role.click();
	await expect(role).not.toBeChecked();
	await admin.waitForLoadState('networkidle');
	await signOut(admin.request);
	await admin.context().close();

	page.once('dialog', (d) => void d.accept());
	await page.goto('/account');
	if (new URL(page.url()).pathname === '/login') await signIn(page, former);
	await expect(page).toHaveURL('/account');
	await expect.poll(() => entries(page)).toEqual(['Ride', 'On this phone', 'Account']);
	await primary(page).getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(page.getByText('A ride on this phone was not finished')).toBeVisible();
	await expect.poll(() => entries(page)).toEqual(['Ride', 'On this phone', 'Account']);
	await page.getByRole('button', { name: 'Finish it now' }).click();
	await primary(page).getByRole('link', { name: 'On this phone', exact: true }).click();
	// The server takes nothing from somebody without the role: the ride can only be deleted here.
	await page.getByRole('button', { name: 'Delete from this phone' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: /^Delete/ }).click();
	await expect(page.getByText('No rides on this phone yet')).toBeVisible();
	await expect.poll(() => entries(page)).toEqual(['Account']);
	await expect(status(page, 'Synced')).toBeVisible();
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	for (const [width, height] of [[390, 844], [1280, 800], [568, 320]])
		test(`Ride leads on to the pages that work, at ${width} by ${height}`, async ({ page }) => {
			await page.setViewportSize({ width, height });
			await signIn(page, rider);
			await expect(page).toHaveURL('/ride');
			const notice = page.locator('noscript > p');
			await expect(notice).toHaveText('This screen needs JavaScript');
			const links = page.locator('noscript > nav a');
			await expect(links).toHaveText(['History', 'Settings', 'Account']);
			const card = (await notice.boundingBox())!;
			for (const link of await links.all()) {
				await expect(link).toBeInViewport({ ratio: 1 });
				const box = (await link.boundingBox())!;
				expect(box.height).toBeGreaterThanOrEqual(44);
				expect(box.y).toBeGreaterThanOrEqual(card.y + card.height);
			}
			for (const name of ['History', 'Settings', 'Account']) {
				await page.goto('/ride');
				await links.filter({ hasText: name }).click();
				await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
			}
			await page.goto('/rides');
			await expect(links).toHaveText(['History', 'Settings', 'Account']);
		});

	test('somebody who does not ride is led to their own pages alone', async ({ page }) => {
		await signIn(page, person);
		await page.goto('/ride');
		await expect(page.locator('noscript > nav a')).toHaveText(['Account']);
	});
});
