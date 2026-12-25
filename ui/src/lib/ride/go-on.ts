// After a page load the ride it ended goes on recording by itself (design § 3 "Crash, reload, dead battery"). The shell
// of every page asks for it, so the recorder is loaded only when there is such a ride.
import { toast } from '@hom3lab/tenant-kit-ui';
import type { Offline } from '../offline/client';
import { lastSecond, openRide } from './chunks';

/** A ride whose last second is this old or older asks, on the ride screen; so does one from ahead of the phone's clock. */
const FRESH_MS = 5 * 60_000;

async function take(o: Offline): Promise<void> {
	if (!o.identity.permissions.includes('ride:write')) return;
	const row = await openRide(o.store);
	// A pause the rider made is the rider's to end.
	if (!row || (row.state === 'paused' && !row.autoPaused)) return;
	const age = Date.now() - (await lastSecond(o.store, row));
	if (age < 0 || age >= FRESH_MS) return;
	const [{ rideSession }, { keptProfile }] = await Promise.all([import('./session'), import('./profile-sync')]);
	const s = rideSession(o);
	s.profile ??= (await keptProfile(o.store))?.profile;
	if (await s.goOn(row)) toast('The page was loaded again. Your ride goes on.');
}

let once: Promise<void> | undefined;

/** Runs once for each page load: a page that stays open never takes over a ride that another tab lets go later. */
export function goOn(o: Offline): Promise<void> {
	return (once ??= take(o).catch(() => undefined));
}
