// What a sign-out would delete with the person's data: the ride left open on this phone (design § 3).
import { OfflineError, type Store } from '@hom3lab/tenant-kit-ui/offline';
import { openRide, parseRide } from './chunks';
import type { RideLock } from './lock';

const ANSWER_MS = 3_000;

/** left: Resume and Finish it now can end it; elsewhere: another tab records it; unreadable: nothing can. */
export type Unfinished = { id: string; why: 'left' | 'elsewhere' | 'unreadable' };

async function find(store: Store, lock: Pick<RideLock, 'elsewhere'>): Promise<Unfinished | undefined> {
	const row = await openRide(store);
	if (!row) return undefined;
	if (await lock.elsewhere()) return { id: row.id, why: 'elsewhere' };
	try {
		await parseRide(store, row.id);
	} catch (e) {
		if (e instanceof OfflineError) throw e;
		return { id: row.id, why: 'unreadable' };
	}
	return { id: row.id, why: 'left' };
}

/** The ride to ask about before a sign-out; none too when the store refuses or stays silent, which deletes nothing. */
export async function unfinishedRide(
	store: Store,
	lock: Pick<RideLock, 'elsewhere'>,
	answerMs = ANSWER_MS
): Promise<Unfinished | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const silent = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), answerMs)));
	return Promise.race([find(store, lock).catch(() => undefined), silent]).finally(() => clearTimeout(timer));
}
