// The rider's profile on this phone (design § 3 "Settings", § 8): fetched from /api/profile at every online start and
// kept in the local profile collection as { key: 'me', profile, fetchedAt }; offline, the kept one is used. A save is
// kept here and queued as SaveProfile, naming the server version it was edited from; the server refuses it
// (stale_profile) when it holds a newer one, and the phone then takes the server's. Two tabs share the profile kept
// here: a save changes its screen's own fields only, and is refused when those were changed since the screen read them.
import { clone, create, equals, fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
import type { Entry, Outbox, Store, WriteTx } from '@hom3lab/tenant-kit-ui/offline';
import { appName } from '../app';
import {
	ProfileSchema,
	SaveProfileRequestSchema,
	SaveProfileResponseSchema,
	type Profile
} from '../gen/trackstand/v1/profile_pb';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb';

const FETCH_TIMEOUT_MS = 5_000;

export type ProfileRow = { key: 'me'; profile: JsonValue; fetchedAt: string };
export type KeptProfile = { profile: Profile; fetchedAt: string };

/** The server's profile, or undefined when it cannot be asked or does not answer one (offline, 401, 403, 5xx). */
async function fetchProfile(): Promise<Profile | undefined> {
	if (navigator.onLine === false) return undefined;
	try {
		const res = await fetch('/api/profile', {
			credentials: 'same-origin',
			headers: { accept: 'application/json' },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!res.ok) return undefined;
		return fromJson(ProfileSchema, (await res.json()) as JsonValue, { ignoreUnknownFields: true });
	} catch {
		return undefined;
	}
}

export const saveProfileMethod = { procedure: `/${TrackstandService.typeName}/SaveProfile`, input: SaveProfileRequestSchema };
/** The outbox group of every SaveProfile: the sync sheet shows them as one row. */
export const PROFILE_GROUP = 'profile';
export const REPLACED = 'Your settings were changed on another device. Those are shown now.';
const STALE = 'stale_profile';

/** What the screens that save here may change; the rest of the profile is Settings', which saves on the server. */
export type OwnFields = Partial<Pick<Profile, 'staticLayout' | 'routeLayout' | 'wheelMm' | 'wheelConfirmed'>>;

/** The fields of a save were changed since its screen read them: nothing was saved, and `kept` holds what is kept. */
export class ProfileChanged extends Error {
	constructor(readonly kept: Profile) {
		super('the profile was changed since it was read');
	}
}

/** Runs fn while no other tab does: the store cannot read inside a write. Unguarded where the browser has no Web Locks. */
const alone = async <T>(fn: () => Promise<T>): Promise<T> =>
	globalThis.navigator?.locks ? navigator.locks.request(`${appName}:profile`, fn) : fn();

async function keep(store: Store, profile: Profile): Promise<KeptProfile> {
	const row: ProfileRow = { key: 'me', profile: toJson(ProfileSchema, profile), fetchedAt: new Date().toISOString() };
	await store.write((tx) => tx.put('profile', row));
	return { profile, fetchedAt: row.fetchedAt };
}

/** SaveProfile entries not yet applied, refused ones aside: the phone's own edit, which a fetch must not replace. */
const pendingSaves = async (store: Store) =>
	(await store.entries({ group: PROFILE_GROUP, states: ['waiting', 'stuck'] })).filter((e) => e.method === saveProfileMethod.procedure);

/**
 * Fetches and keeps the profile when the server answers, unless a save made on this phone is still to be sent;
 * otherwise the one kept on this phone, if any.
 */
export async function syncProfile(store: Store): Promise<KeptProfile | undefined> {
	const fetched = await fetchProfile();
	return alone(async () => (fetched && (await pendingSaves(store)).length === 0 ? keep(store, fetched) : keptProfile(store)));
}

// A stuck save is retried first when the person retries: left in, it would apply and this one be refused as stale.
const UNSENT: Entry['state'][] = ['waiting', 'stuck'];

/**
 * Changes `change` of the profile kept on this phone and queues SaveProfile from the version kept, in one write; `read`
 * is the profile the screen read. A save of an earlier edit still waiting or stuck goes, as this one carries it too (two
 * saves from one base would refuse the second as stale). Returns the profile now kept.
 * Rejects with ProfileChanged, when no profile is kept here, and with the store's refusal.
 */
export function saveProfile(store: Store, read: Profile, change: OwnFields): Promise<Profile> {
	return alone(async () => {
		const kept = await keptProfile(store);
		if (!kept) throw new Error('no profile is kept on this phone');
		const own = ({ staticLayout, routeLayout, wheelMm, wheelConfirmed }: Profile) => {
			const all = { staticLayout, routeLayout, wheelMm, wheelConfirmed };
			return create(ProfileSchema, Object.fromEntries(Object.entries(all).filter(([field]) => field in change)));
		};
		if (!equals(ProfileSchema, own(kept.profile), own(read))) throw new ProfileChanged(kept.profile);
		const base = kept.profile.updatedAt;
		const earlier = (await store.entries({ group: PROFILE_GROUP, states: UNSENT })).map((e) => e.id);
		const local = clone(ProfileSchema, { ...kept.profile, ...change });
		const sent = clone(ProfileSchema, local);
		sent.updatedAt = undefined;
		const row: ProfileRow = { key: 'me', profile: toJson(ProfileSchema, local), fetchedAt: kept.fetchedAt };
		const request = create(SaveProfileRequestSchema, { profile: sent, baseUpdatedAt: base });
		await store.write((tx) => {
			tx.put('profile', row);
			tx.enqueue(saveProfileMethod, request, { group: PROFILE_GROUP });
		});
		if (earlier.length > 0) await store.discard({ ids: earlier, states: UNSENT });
		return local;
	});
}

/** SaveProfile applied (collections.ts `applied`): the phone keeps what was saved, with the server's new version. */
export function profileApplied(tx: WriteTx, entry: Entry, response: JsonValue): void {
	const saved = fromJson(SaveProfileRequestSchema, entry.body, { ignoreUnknownFields: true }).profile;
	if (!saved) return;
	saved.updatedAt = fromJson(SaveProfileResponseSchema, response, { ignoreUnknownFields: true }).updatedAt;
	const row: ProfileRow = { key: 'me', profile: toJson(ProfileSchema, saved), fetchedAt: new Date().toISOString() };
	tx.put('profile', row);
}

/**
 * Saves the server refused as stale_profile: once the server's profile is fetched and kept, they are discarded and it
 * is returned, for the page to show with REPLACED. Undefined when there is none, or the server did not answer (the
 * refusals stay for the next try).
 */
export async function replaceStaleProfile(store: Store): Promise<KeptProfile | undefined> {
	const stale = (await store.entries({ group: PROFILE_GROUP, states: ['refused'] })).filter(
		(e) => e.method === saveProfileMethod.procedure && e.refusal?.name === STALE
	);
	if (stale.length === 0) return undefined;
	const fetched = await fetchProfile();
	if (!fetched) return undefined;
	const kept = await keep(store, fetched);
	await store.discard({ ids: stale.map((e) => e.id) });
	return kept;
}

/** Follows the outbox while a page shows the profile: a stale refusal replaces it, and onReplaced is told. */
export function watchStaleProfile(o: { store: Store; outbox: Outbox }, onReplaced: (kept: KeptProfile) => void): () => void {
	let running = false;
	let again = false;
	let stopped = false;
	const check = async () => {
		if (running) return void (again = true);
		running = true;
		try {
			do {
				again = false;
				const kept = await replaceStaleProfile(o.store).catch(() => undefined);
				if (kept && !stopped) onReplaced(kept);
			} while (again && !stopped);
		} finally {
			running = false;
		}
	};
	const unsubscribe = o.outbox.status.subscribe((s) => {
		if (s.refused > 0) void check();
	});
	return () => {
		stopped = true;
		unsubscribe();
	};
}

/** The profile kept on this phone, without asking the server. */
export async function keptProfile(store: Store): Promise<KeptProfile | undefined> {
	const kept = await store.read<ProfileRow>('profile', 'me');
	return kept && { profile: fromJson(ProfileSchema, kept.profile, { ignoreUnknownFields: true }), fetchedAt: kept.fetchedAt };
}
