import { expect, test, type Page } from '@playwright/test';
import { member, origin, ownAddress, person, signIn } from './env';
import { makeRider, newRider } from './ride';

// Home leads each person to their work, and the navigation offers what they may use, with an icon each.
const HEADERS = ownAddress('home');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const primary = (page: Page) => page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
/** The names in the navigation, in order, without the brand. */
const entries = async (page: Page) =>
	(await primary(page).getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => t !== 'trackstand');

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await makeRider(context, rider, true);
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
	await expect.poll(() => entries(page)).toEqual(['Account', 'Users', 'Roles']);
	await page.context().clearCookies();
	await signIn(page, member);
	await expect(page).toHaveURL('/account');
	await expect.poll(() => entries(page)).toEqual(['Account']);
});

test('the installed app opens on Ride and stays the same app', async ({ page }) => {
	const res = await page.request.get('/manifest.webmanifest');
	expect(await res.json()).toMatchObject({ start_url: '/ride', id: '/' });
});
