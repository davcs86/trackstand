import { sharedView } from '../../lib/server/shared.js';
import type { PageServerLoad } from './$types';

// The viewer of a shared ride (lib/server/shared.ts). lib/slots/handle.ts sets the headers every answer of /share
// carries (Referrer-Policy, noindex, no-store).
// Without JavaScript the page reloads itself by a <noscript> meta refresh (never a header: it would reload JS pages too).
const REFRESH_S = 15;

export const load: PageServerLoad = async (event) => ({ refreshS: REFRESH_S, ...(await sharedView(event)) });
