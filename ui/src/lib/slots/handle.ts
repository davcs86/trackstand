import type { Handle } from '@sveltejs/kit/hooks';

/**
 * The app's own server hook. The kit runs it on every request after it has read the session (event.locals.user) and
 * before it sends an anonymous visitor to /login: tenantkit.yaml's ui.public_paths name the app's paths reachable
 * without a session.
 *
 * Every answer of /share (its page, its __data.json and its 404) carries the share token in its URL: it sends only the
 * origin as a Referer, is kept out of search engines and out of every cache (design § 7, § 9).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	if (event.url.pathname === '/share') {
		response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
		response.headers.set('x-robots-tag', 'noindex');
		response.headers.set('cache-control', 'no-store');
	}
	return response;
};
