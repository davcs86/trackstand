// tenantkit: generated, do not edit
import type { RequestHandler } from './$types';

// The icon a browser asks for by itself; the app's own ui/static/favicon.ico is served in its place.
export const GET: RequestHandler = () =>
	new Response(null, {
		status: 302,
		headers: { location: '/icons/icon-192.png', 'cache-control': 'max-age=86400' }
	});
