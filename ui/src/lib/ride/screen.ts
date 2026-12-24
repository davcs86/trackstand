// What the shell (slots/Layout.svelte) and the ride screen share: on a phone the screen of an open ride stands without
// the shell, and draws the sync status itself.
import { createContext } from 'svelte';
import type { Sync } from '../offline/client';

export const [rideShell, setRideShell] = createContext<{
	readonly sync: Sync | undefined;
	/** The shell is away: the ride has the whole window. */
	readonly bare: boolean;
}>();

/** A window of a phone, upright or turned (TS-02). */
export const PHONE = '(width < 768px) or (height < 500px)';

export const SIGN_IN_AFTER = 'Sign in after your ride. It’s saved on this phone.';
