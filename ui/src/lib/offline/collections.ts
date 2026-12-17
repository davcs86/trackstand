import type { Collections, Outbox } from '@hom3lab/tenant-kit-ui/offline';
import { finishApplied } from '../ride/chunks';
import { profileApplied } from '../ride/profile-sync';
import { revokeApplied } from '../ride/shares';

/**
 * What the app keeps on the device for each person: one IndexedDB object store per collection, with its key path and
 * indexes (lib/offline/client.ts opens them). Raise version whenever collections change; migrate runs in the upgrade.
 *
 * - rides: one row per ride the phone holds, by its id (lib/ride/chunks.ts RideRow); `state` is the recorder's state.
 * - samples: the open rides' samples, by ride and index `i`; `seq` is set when a sample is sealed into a chunk.
 * - profile: one row, key 'me', with the last fetched or saved `profile` (its updatedAt the server version it was
 *   saved from or as) and `fetchedAt`.
 * - shares: the links minted for a ride, by share id (lib/ride/shares.ts ShareRow); never a token.
 */
export const collections: Collections = {
	rides: { keyPath: 'id', indexes: { state: 'state' } },
	samples: { keyPath: ['rideId', 'i'] },
	profile: { keyPath: 'key' },
	shares: { keyPath: 'id', indexes: { rideId: 'rideId' } }
};
export const version = 1;
export function migrate(db: IDBDatabase, from: number): void {
	void db;
	void from;
}

/** The sync sheet's name for each replayable method (its procedure, /package.Service/Method); unnamed ones show it. */
export const names: Record<string, string> = {
	'/trackstand.v1.TrackstandService/CreateRide': 'Start ride',
	'/trackstand.v1.TrackstandService/AppendRideChunk': 'Ride data',
	'/trackstand.v1.TrackstandService/FinishRide': 'Finish ride',
	'/trackstand.v1.TrackstandService/SaveProfile': 'Save settings',
	'/trackstand.v1.TrackstandService/RevokeShare': 'Revoke link'
};

/**
 * Runs in the transaction that deletes an applied entry, whichever page drains (lib/offline/client.ts registers each).
 * Its operations commit with that delete; a handler that throws keeps the entry and counts as a server error.
 */
export const applied: Record<string, Parameters<Outbox['onApplied']>[1]> = {
	// The server has every chunk: the samples go; the row keeps the summary stored at finish.
	'/trackstand.v1.TrackstandService/FinishRide': finishApplied,
	// The profile kept on this phone takes the server's new version: the next save names it as its base.
	'/trackstand.v1.TrackstandService/SaveProfile': profileApplied,
	// The server revoked the link: this phone forgets it.
	'/trackstand.v1.TrackstandService/RevokeShare': revokeApplied
};
