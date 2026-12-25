// What a ride keeps on the phone, the three messages built from it, "Send again", and the clean-up once it is applied.
import { create, fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
import { timestampFromMs } from '@bufbuild/protobuf/wkt';
import type { Entry, Store, WriteTx } from '@hom3lab/tenant-kit-ui/offline';
import {
	AppendRideChunkRequestSchema,
	CreateRideRequestSchema,
	FinishRideRequestSchema,
	RideSettingsSchema,
	SampleSchema,
	type AppendRideChunkRequest,
	type RideKind,
	type RideSettings,
	type Sample
} from '../gen/trackstand/v1/rides_pb';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb';

export const CHUNK_SAMPLES = 60;
const MAX_ENTRY_BYTES = 48_000;
// The entry around its body in an upload: id, userId, method, createdAt and the JSON punctuation, with room to spare.
const ENTRY_OVERHEAD_BYTES = 512;

export type RideState = 'recording' | 'paused' | 'finished';

/** One ride on this phone. settings and summary are protobuf JSON; times are epoch milliseconds. */
export type RideRow = {
	id: string;
	kind: RideKind;
	name: string;
	startedAt: number;
	settings: JsonValue;
	/** A route ride begun before the rider confirmed a wheel size: speed and distance come from GPS alone, to its end. */
	gpsOnly?: boolean;
	state: RideState;
	/** Set while the ride is paused by the recorder itself, not by the rider. */
	autoPaused?: boolean;
	endedAt?: number;
	/** Set at finish: the chunks FinishRide names. */
	chunkCount?: number;
	/** Set at finish: computeSummary over the samples, what the server computes from the same chunks. */
	summary?: JsonValue;
};

/** One second of an open ride; seq is set in the write that seals it into a chunk, and never changes after. */
export type SampleRow = { rideId: string; i: number; seq?: number; sample: JsonValue };

export const createRide = { procedure: `/${TrackstandService.typeName}/CreateRide`, input: CreateRideRequestSchema };
export const appendRideChunk = { procedure: `/${TrackstandService.typeName}/AppendRideChunk`, input: AppendRideChunkRequestSchema };
export const finishRide = { procedure: `/${TrackstandService.typeName}/FinishRide`, input: FinishRideRequestSchema };

export const sampleRange = (rideId: string) => IDBKeyRange.bound([rideId, 0], [rideId, Infinity]);

/** A Timestamp of whole milliseconds: the monotonic clock's fractions would give fractional nanos, which no JSON parses. */
const wholeMs = (ms: number) => timestampFromMs(Math.floor(ms));

export function createRideMessage(row: RideRow) {
	return create(CreateRideRequestSchema, {
		id: row.id,
		kind: row.kind,
		startedAt: wholeMs(row.startedAt),
		settings: fromJson(RideSettingsSchema, row.settings),
		name: row.name
	});
}

export function finishRideMessage(rideId: string, chunkCount: number, endedAt: number) {
	return create(FinishRideRequestSchema, { rideId, chunkCount, endedAt: wholeMs(endedAt) });
}

/** The AppendRideChunk for samples; throws when its outbox entry would pass the kit's 48 000-byte limit. */
export function sealChunk(rideId: string, seq: number, samples: Sample[]): AppendRideChunkRequest {
	const msg = create(AppendRideChunkRequestSchema, { rideId, seq, samples });
	const bytes = new TextEncoder().encode(JSON.stringify(toJson(AppendRideChunkRequestSchema, msg))).length;
	if (bytes + ENTRY_OVERHEAD_BYTES > MAX_ENTRY_BYTES)
		throw new Error(`chunk ${seq} of ride ${rideId} is ${bytes} bytes encoded; an outbox entry is at most 48 000 bytes`);
	if (samples.length === 0 || samples.length > CHUNK_SAMPLES)
		throw new Error(`chunk ${seq} of ride ${rideId} has ${samples.length} samples; a chunk has 1 to ${CHUNK_SAMPLES}`);
	return msg;
}

/** The ride's row and its samples in order. */
export async function loadRide(store: Store, rideId: string): Promise<{ row: RideRow; samples: SampleRow[] } | undefined> {
	const row = await store.read<RideRow>('rides', rideId);
	if (!row) return undefined;
	return { row, samples: await store.list<SampleRow>('samples', { range: sampleRange(rideId) }) };
}

export type OpenRide = { row: RideRow; settings: RideSettings; samples: { i: number; seq?: number; sample: Sample }[] };

/** The ride as the recorder takes it up again; rejects when what is stored of it cannot be read. */
export async function parseRide(store: Store, rideId: string): Promise<OpenRide> {
	const found = await loadRide(store, rideId);
	if (!found) throw new Error(`no ride ${rideId} on this phone`);
	return {
		row: found.row,
		settings: fromJson(RideSettingsSchema, found.row.settings),
		samples: found.samples.map((r) => ({ i: r.i, seq: r.seq, sample: fromJson(SampleSchema, r.sample) }))
	};
}

/** The ride left recording or paused on this phone, if any (the newest). */
export async function openRide(store: Store): Promise<RideRow | undefined> {
	const open = (await store.list<RideRow>('rides')).filter((r) => r.state === 'recording' || r.state === 'paused');
	return open.sort((a, b) => b.startedAt - a.startedAt)[0];
}

/** Epoch milliseconds of the ride's last second on this phone, its start when it has none. */
export async function lastSecond(store: Store, row: RideRow): Promise<number> {
	const last = (await store.list<SampleRow>('samples', { range: sampleRange(row.id) })).at(-1);
	return row.startedAt + (last ? fromJson(SampleSchema, last.sample).tMs : 0);
}

/** The sealed samples' chunks, by their stored seq: the same messages the recorder sealed. */
function chunksOf(rideId: string, rows: SampleRow[]): AppendRideChunkRequest[] {
	const bySeq = new Map<number, Sample[]>();
	for (const r of rows) {
		if (r.seq === undefined) continue;
		const list = bySeq.get(r.seq) ?? [];
		list.push(fromJson(SampleSchema, r.sample));
		bySeq.set(r.seq, list);
	}
	return [...bySeq.keys()].sort((a, b) => a - b).map((seq) => sealChunk(rideId, seq, bySeq.get(seq)!));
}

/**
 * "Send again": queues CreateRide, every sealed chunk and, once the ride is finished, FinishRide afresh, then discards
 * the ride's earlier entries. In that order a tab closed in between leaves a ride queued twice, and never one that
 * nothing sends: the content is what was sent before, so the server answers success for what it already has.
 */
export async function resend(store: Store, rideId: string): Promise<void> {
	const ride = await loadRide(store, rideId);
	if (!ride) throw new Error(`no ride ${rideId} on this phone`);
	const { row } = ride;
	const created = createRideMessage(row);
	const chunks = chunksOf(rideId, ride.samples);
	const finished =
		row.state === 'finished' ? finishRideMessage(rideId, row.chunkCount ?? chunks.length, row.endedAt ?? row.startedAt) : undefined;
	const earlier = (await store.entries({ group: rideId })).map((e) => e.id);
	await store.write((tx) => {
		tx.enqueue(createRide, created, { group: rideId });
		for (const c of chunks) tx.enqueue(appendRideChunk, c, { group: rideId });
		if (finished) tx.enqueue(finishRide, finished, { group: rideId });
	});
	await store.discard({ ids: earlier });
}

/**
 * FinishRide applied: the server has every chunk, so the samples go. The handler cannot read (it only adds operations
 * to the acknowledging write); every sample index is below chunkCount × 60, and deleting an absent key does nothing.
 */
export function finishApplied(tx: WriteTx, entry: Entry): void {
	const { rideId, chunkCount } = fromJson(FinishRideRequestSchema, entry.body);
	for (let i = 0; i < chunkCount * CHUNK_SAMPLES; i++) tx.delete('samples', [rideId, i]);
}

/** Uploaded: finished, its samples deleted by finishApplied, and nothing of it left in the outbox. */
export async function isUploaded(store: Store, row: RideRow): Promise<boolean> {
	if (row.state !== 'finished') return false;
	if ((await store.list('samples', { range: sampleRange(row.id), limit: 1 })).length > 0) return false;
	return (await store.entries({ group: row.id })).length === 0;
}

/**
 * Finished, and nothing in the outbox would send it: a tab closed in the middle of a "Send again" or a Delete left it.
 * The entries are read first: the write that takes the last one away takes the samples too.
 */
export async function isStranded(store: Store, row: RideRow): Promise<boolean> {
	if (row.state !== 'finished' || (await store.entries({ group: row.id })).length > 0) return false;
	return (await store.list('samples', { range: sampleRange(row.id), limit: 1 })).length > 0;
}

/**
 * How many rides are stranded. Asked after every write, and a recorder writes each second: it reads only the rides
 * that have samples, which an uploaded one has not.
 */
export async function countStranded(store: Store): Promise<number> {
	let n = 0;
	for (let range: IDBKeyRange | undefined; ; ) {
		const [first] = await store.list<SampleRow>('samples', { range, limit: 1 });
		if (!first) return n;
		const row = await store.read<RideRow>('rides', first.rideId);
		if (row && (await isStranded(store, row))) n++;
		range = IDBKeyRange.lowerBound([first.rideId, Infinity]);
	}
}

/** Keeps the `keep` newest uploaded rides' summaries; a ride not uploaded is never pruned. */
export async function pruneFinished(store: Store, keep = 20): Promise<void> {
	const uploaded: RideRow[] = [];
	for (const row of await store.list<RideRow>('rides')) if (await isUploaded(store, row)) uploaded.push(row);
	const old = uploaded.sort((a, b) => b.startedAt - a.startedAt).slice(keep);
	if (old.length > 0) await store.write((tx) => old.forEach((r) => tx.delete('rides', r.id)));
}
