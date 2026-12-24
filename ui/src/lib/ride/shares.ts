// The links minted for a ride (design § 9), as this phone keeps them in the shares collection: never the token, which
// is shown once by the sheet that minted it and kept nowhere. A revoke goes through the outbox in its own group,
// share:<id>, so "Send again" on the ride (which discards the ride's group) never drops it.
import { create, fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
import { timestampDate, timestampMs } from '@bufbuild/protobuf/wkt';
import type { Entry, Store, WriteTx } from '@hom3lab/tenant-kit-ui/offline';
import {
	ListSharesResponseSchema,
	MintShareRequestSchema,
	MintShareResponseSchema,
	RevokeShareRequestSchema
} from '../gen/trackstand/v1/shares_pb';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb';
import { createRideMessage, sampleRange, type RideRow, type SampleRow } from './chunks';

/** expiresAt, madeAt: epoch ms; a row kept before madeAt was has none. revoked: the revoke is queued; the row goes once the server has applied it. */
export type ShareRow = { id: string; rideId: string; withLocation: boolean; expiresAt: number; madeAt?: number; revoked?: boolean };

export const MAX_LIVE_LINKS = 5;
const LIST_TIMEOUT_MS = 5_000;
export const revokeShareMethod = { procedure: `/${TrackstandService.typeName}/RevokeShare`, input: RevokeShareRequestSchema };
export const shareGroup = (id: string) => `share:${id}`;

/** The ride's links that still show it: neither revoked nor expired. */
export const liveLinks = (rows: readonly ShareRow[], nowMs: number) => rows.filter((r) => !r.revoked && r.expiresAt > nowMs);

export const sharesOf = (store: Store, rideId: string) =>
	store.list<ShareRow>('shares', { index: 'rideId', range: IDBKeyRange.only(rideId) });

/** Takes a ride off this phone for good: its row, its samples, its links and whatever of it waits to be sent. */
export async function deleteRide(store: Store, rideId: string): Promise<void> {
	const samples = await store.list<SampleRow>('samples', { range: sampleRange(rideId) });
	const shares = await sharesOf(store, rideId);
	await store.discard({ group: rideId });
	await store.write((tx) => {
		for (const s of samples) tx.delete('samples', [s.rideId, s.i]);
		for (const s of shares) tx.delete('shares', s.id);
		tx.delete('rides', rideId);
	});
}

export type Minted = { row: ShareRow; token: string };
/**
 * too_many: the server counts 5 live links; finished: it knows the ride as finished; no_answer: it may have made the
 * link, whose token is lost; failed: another refusal.
 */
export type MintFailure = 'too_many' | 'finished' | 'no_answer' | 'failed';

const REFUSALS: Record<string, MintFailure> = { too_many_shares: 'too_many', ride_finished: 'finished' };

/** Mints a link for the ride (creating it on the server when its CreateRide is still queued) and keeps its row. */
export async function mintShare(store: Store, ride: RideRow, withLocation: boolean): Promise<Minted | MintFailure> {
	const request = create(MintShareRequestSchema, { ride: createRideMessage(ride), withLocation });
	let res: Response;
	try {
		res = await fetch('/api/shares', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify(toJson(MintShareRequestSchema, request, { useProtoFieldName: true }))
		});
	} catch {
		return 'no_answer';
	}
	if (!res.ok) {
		const { name } = (await res.json().catch(() => ({}))) as { name?: string };
		return (name && REFUSALS[name]) || (res.status >= 500 ? 'no_answer' : 'failed');
	}
	let answer;
	try {
		answer = fromJson(MintShareResponseSchema, (await res.json()) as JsonValue, { ignoreUnknownFields: true });
	} catch {
		return 'no_answer';
	}
	const row: ShareRow = {
		id: answer.shareId,
		rideId: ride.id,
		withLocation,
		expiresAt: answer.expiresAt ? timestampDate(answer.expiresAt).getTime() : 0,
		madeAt: Date.now()
	};
	// A store that refuses the row does not take the link away: learnShares finds it later.
	await store.write((tx) => tx.put('shares', row)).catch(() => undefined);
	return { row, token: answer.token };
}

/**
 * Keeps a row of each live link of the ride that the server has and this phone does not know, as when its answer was
 * lost. Rejects when the server does not say.
 */
export async function learnShares(store: Store, rideId: string): Promise<void> {
	// Also those of before the question: a revoke applied meanwhile took its row away, and must not bring it back.
	const known = new Set((await sharesOf(store, rideId)).map((r) => r.id));
	const res = await fetch(`/api/shares?ride=${rideId}`, {
		credentials: 'same-origin',
		headers: { accept: 'application/json' },
		signal: AbortSignal.timeout(LIST_TIMEOUT_MS)
	});
	if (!res.ok) throw new Error(`the links of a ride answered ${res.status}`);
	const { shares } = fromJson(ListSharesResponseSchema, (await res.json()) as JsonValue, { ignoreUnknownFields: true });
	for (const r of await sharesOf(store, rideId)) known.add(r.id);
	const rows: ShareRow[] = shares
		.filter((s) => !known.has(s.shareId))
		.map((s) => ({
			id: s.shareId,
			rideId,
			withLocation: s.withLocation,
			expiresAt: s.expiresAt ? timestampMs(s.expiresAt) : 0,
			...(s.createdAt && { madeAt: timestampMs(s.createdAt) })
		}));
	if (rows.length > 0) await store.write((tx) => rows.forEach((r) => tx.put('shares', r)));
}

/** Marks the link revoked and queues RevokeShare in one write: the feed stops counting it at once. */
export function revokeShare(store: Store, row: ShareRow): Promise<void> {
	const revoked: ShareRow = { ...row, revoked: true };
	return store.write((tx) => {
		tx.put('shares', revoked);
		tx.enqueue(revokeShareMethod, create(RevokeShareRequestSchema, { shareId: row.id }), { group: shareGroup(row.id) });
	});
}

/** The server revoked the link: its row goes. */
export function revokeApplied(tx: WriteTx, entry: Entry): void {
	tx.delete('shares', fromJson(RevokeShareRequestSchema, entry.body).shareId);
}
