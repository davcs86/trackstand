// The rider's profile on this phone (design § 3 "Settings"): fetched from /api/profile at every online start and kept
// in the local profile collection as { key: 'me', profile, fetchedAt }; offline, the kept one is used. Saving is Task 17.
import { fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
import type { Store } from '@hom3lab/tenant-kit-ui/offline';
import { ProfileSchema, type Profile } from '../gen/trackstand/v1/profile_pb';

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

/** Fetches and keeps the profile when the server answers; otherwise the one kept on this phone, if any. */
export async function syncProfile(store: Store): Promise<KeptProfile | undefined> {
	const fetched = await fetchProfile();
	if (fetched) {
		const row: ProfileRow = { key: 'me', profile: toJson(ProfileSchema, fetched), fetchedAt: new Date().toISOString() };
		await store.write((tx) => tx.put('profile', row));
		return { profile: fetched, fetchedAt: row.fetchedAt };
	}
	return keptProfile(store);
}

/** The profile kept on this phone, without asking the server. */
export async function keptProfile(store: Store): Promise<KeptProfile | undefined> {
	const kept = await store.read<ProfileRow>('profile', 'me');
	return kept && { profile: fromJson(ProfileSchema, kept.profile, { ignoreUnknownFields: true }), fetchedAt: kept.fetchedAt };
}
