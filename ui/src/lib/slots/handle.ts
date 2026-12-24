import type { Handle } from '@sveltejs/kit/hooks';
import { nav } from '../nav.js';

/** Of the app's own entries, those that need JavaScript. */
const OFFLINE = ['/ride', '/rides'];

/** The kit's notice of an (offline) screen without JavaScript leads nowhere: under it, the pages that work without. */
const waysOn = (permissions: readonly string[]) =>
	`<noscript><nav aria-label="Pages" class="fixed inset-x-5 bottom-2 mx-auto flex max-w-100 flex-wrap justify-center gap-x-5 text-(length:--font-size-body)">${[
		...nav.filter((e) => !OFFLINE.includes(e.href) && e.permission !== undefined && permissions.includes(e.permission)),
		{ href: '/account', label: 'Account' }
	]
		.map((e) => `<a href="${e.href}" class="flex min-h-11 items-center font-semibold underline">${e.label}</a>`)
		.join('')}</nav></noscript>`;

/**
 * The app's own server hook. The kit runs it on every request after it has read the session (event.locals.user) and
 * before it sends an anonymous visitor to /login: tenantkit.yaml's ui.public_paths name the app's paths reachable
 * without a session.
 *
 * Every answer of /share (its page, its __data.json and its 404) carries the share token in its URL: it sends only the
 * origin as a Referer, is kept out of search engines and out of every cache (design § 7, § 9).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const offline = event.route.id?.startsWith('/(offline)/') ?? false;
	const ways = offline ? waysOn((await event.locals.user)?.permissions ?? []) : '';
	const response = await resolve(event, { transformPageChunk: ({ html }) => (ways ? html.replace('</body>', `${ways}</body>`) : html) });
	if (event.url.pathname === '/share') {
		response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
		response.headers.set('x-robots-tag', 'noindex');
		response.headers.set('cache-control', 'no-store');
	}
	return response;
};
