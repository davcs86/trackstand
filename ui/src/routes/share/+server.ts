import { isHttpError, json } from '@sveltejs/kit';
import { sharedView } from '../../lib/server/shared.js';
import type { RequestHandler } from './$types';

// The page's own 5 s refresh asks /share for JSON (Accept: application/json): the same view, or one 404 for a link
// that cannot be shown. A browser's navigation (Accept: text/html) gets the page. Never cached (lib/slots/handle.ts).
export const GET: RequestHandler = async (event) => {
	try {
		return json(await sharedView(event));
	} catch (err) {
		if (isHttpError(err)) return json({ message: err.body.message }, { status: err.status });
		throw err;
	}
};
