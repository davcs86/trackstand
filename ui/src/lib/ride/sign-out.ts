// What a sign-out would delete with the person's data: the ride left open on this phone (design § 3), or a finished one
// that waits for "Send again". The kit's own sign-out asks about a ride with a part still in the outbox.
import { OfflineError, type Store } from '@hom3lab/tenant-kit-ui/offline';
import { isStranded, openRide, parseRide, type RideRow } from './chunks';
import type { RideLock } from './lock';

export const ANSWER_MS = 3_000;

/**
 * left: Resume and Finish it now can end it; elsewhere: another tab records it; unreadable: nothing can; unsent: it is
 * finished, and only "Send again" uploads it.
 */
export type Unfinished = { id: string; why: 'left' | 'elsewhere' | 'unreadable' | 'unsent' };

/** What `answer` gives, or `late` when it is refused or takes longer than `ms`. */
export function within<T>(answer: Promise<T>, ms: number, late: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const silent = new Promise<T>((resolve) => (timer = setTimeout(() => resolve(late), ms)));
	return Promise.race([answer.catch(() => late), silent]).finally(() => clearTimeout(timer));
}

async function whyOpen(store: Store, lock: Pick<RideLock, 'elsewhere'>, id: string): Promise<Unfinished> {
	if (await lock.elsewhere()) return { id, why: 'elsewhere' };
	try {
		await parseRide(store, id);
	} catch (e) {
		return { id, why: e instanceof OfflineError ? 'left' : 'unreadable' };
	}
	return { id, why: 'left' };
}

async function unsent(store: Store): Promise<Unfinished | undefined> {
	for (const row of await store.list<RideRow>('rides')) if (await isStranded(store, row)) return { id: row.id, why: 'unsent' };
	return undefined;
}

/**
 * The ride to ask about before a sign-out, 'left' when nothing more is known of it in time. 'silent': the store refused
 * or did not say in time whether there is one, so the sign-out must delete nothing, also when the store answers later.
 */
export async function unfinishedRide(
	store: Store,
	lock: Pick<RideLock, 'elsewhere'>,
	answerMs = ANSWER_MS
): Promise<Unfinished | 'silent' | undefined> {
	const row = await within<RideRow | 'silent' | undefined>(openRide(store), answerMs, 'silent');
	if (row === 'silent') return row;
	if (!row) return within<Unfinished | 'silent' | undefined>(unsent(store), answerMs, 'silent');
	return within(whyOpen(store, lock, row.id), answerMs, { id: row.id, why: 'left' });
}
