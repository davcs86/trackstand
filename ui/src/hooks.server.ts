// tenantkit: generated, do not edit
import { redirect } from '@sveltejs/kit';
import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { originGuard, sessionHandle } from '@hom3lab/tenant-kit-server';
import { readTheme, THEME_RESOLVE_SCRIPT } from '@hom3lab/tenant-kit-ui';
import { server } from './lib/server/api.js';
import { handle as tenantHandle } from './lib/slots/handle.js';

// Reachable without a session; elsewhere an anonymous visitor goes to /login, or gets 401 from the routes client code calls.
// The app's own, tenantkit.yaml's ui.public_paths, follow the kit's; PUBLIC_UNDER admits every path below a pattern.
const PUBLIC = new Set([
	'/login',
	'/logout',
	'/healthz',
	'/healthz/api',
	'/auth/login',
	'/auth/callback',
	'/offline/shell',
	'/offline/page',
	'/manifest.webmanifest',
	'/share'
]);

const signedIn: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	if (!PUBLIC.has(path) && (await event.locals.user) === null) {
		// Client code fetches these: it is told 401, which it can tell from a page, instead of a redirect.
		if (path.startsWith('/api/') || path === '/offline/identity' || path === '/offline/outbox')
			return new Response(null, { status: 401 });
		redirect(303, toLogin(event.request.method, event.url));
	}
	return resolve(event);
};

// A page asked for with GET comes back after sign-in: /login's next, which the sign-in checks is a path of this app.
function toLogin(method: string, url: URL): string {
	const asked = url.pathname + url.search;
	return method === 'GET' && asked !== '/' ? `/login?next=${encodeURIComponent(asked)}` : '/login';
}

// The notice of an (offline) screen without JavaScript: one sentence, in the centred card of the pages outside the shell.
const NO_JS =
	'<noscript><p class="fixed inset-5 m-auto h-fit max-w-100 rounded-(--radius-card-section) border bg-card p-3.5 text-(length:--font-size-body) text-card-foreground">This screen needs JavaScript</p></noscript>';

// The server renders the theme cookie into data-theme; the script first in <head> resolves auto before first paint.
const theme: Handle = ({ event, resolve }) => {
	const value = readTheme(event.request.headers.get('cookie') ?? '');
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				.replace('%theme%', value)
				.replace('<head>', `<head><script>${THEME_RESOLVE_SCRIPT}</script>`)
				.replace('</head>', '<link rel="manifest" href="/manifest.webmanifest" /></head>')
				.replace(/<body[^>]*>/, (body) =>
					event.route.id?.startsWith('/(offline)/')
						? body + NO_JS
						: body
				)
	});
};

let handler: Handle | undefined;

export const init: ServerInit = () => {
	server();
};

export const handle: Handle = (input) => {
	if (!handler) {
		const { env, api } = server();
		// The app's own handle (lib/slots/handle.ts) sees the session the kit read, before an anonymous visitor is sent
		// to /login.
		handler = sequence(originGuard(env.origin), sessionHandle(api), tenantHandle, signedIn, theme);
	}
	return handler(input);
};
