// The live feed of a shared ride (design § 9): while a link is live, the page is online and the ride is open,
// a snapshot of the latest figures goes to /api/live every 5 s. Not through the outbox: a late snapshot is worthless,
// so a failed post is dropped, never retried. The position goes only when some live link shares it.
import { create, toJson, type JsonValue } from '@bufbuild/protobuf';
import { get, type Readable } from 'svelte/store';
import type { Sample } from '../gen/trackstand/v1/rides_pb';
import { PublishLiveRequestSchema, SnapshotSchema, SnapshotState, type Snapshot } from '../gen/trackstand/v1/shares_pb';
import type { LiveFigures } from './recorder';

export const LIVE_EVERY_MS = 5_000;

/**
 * The snapshot of `figures`: ride time, distance and the latest sample's readings; the ride's newest position only with
 * location. A pause leaves the readings out and keeps the position: round the newest one it has, the server hides the end
 * distance.
 */
export function snapshotOf(figures: LiveFigures, withLocation: boolean, paused = false): Snapshot {
	const s = figures.sample;
	const now = paused ? undefined : s;
	const snap = create(SnapshotSchema, {
		state: paused ? SnapshotState.PAUSED : SnapshotState.RECORDING,
		rideTimeS: Math.floor(figures.elapsedMs / 1000),
		tMs: s?.tMs ?? 0,
		...(figures.summary.hasDistance && { distanceM: figures.summary.distanceM }),
		...(now?.speed !== undefined && { speed: now.speed }),
		...(now?.hr !== undefined && { hr: now.hr }),
		...(now?.cadence !== undefined && { cadence: now.cadence }),
		...(now?.power !== undefined && { power: now.power })
	});
	const fixed = (x: Sample | undefined) => x?.lat !== undefined && x.lon !== undefined;
	const at = fixed(s) ? s : figures.samples.findLast(fixed);
	if (withLocation && at) {
		snap.lat = at.lat;
		snap.lon = at.lon;
		if (at.accuracy !== undefined) snap.accuracy = at.accuracy;
	}
	return snap;
}

/** What the feed asks of the page each time: undefined when no link is live, else whether one shares location and the ride is paused. */
export type LiveLinks = () => { location: boolean; paused: boolean } | undefined;

export type LiveDeps = {
	every(ms: number, fn: () => void): () => void;
	online(): boolean;
	post(path: string, body: JsonValue): Promise<unknown>;
};

const postJson = (path: string, body: JsonValue) =>
	fetch(path, {
		method: 'POST',
		credentials: 'same-origin',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});

export const browserLive: LiveDeps = {
	every(ms, fn) {
		const id = setInterval(fn, ms);
		return () => clearInterval(id);
	},
	online: () => navigator.onLine !== false,
	post: postJson
};

/** Posts one snapshot of the ride, if a link is live and the page is online. */
export function sendLive(rideId: string, figures: Readable<LiveFigures>, links: LiveLinks, deps: LiveDeps = browserLive): void {
	const live = links();
	if (!live || !deps.online()) return;
	const request = create(PublishLiveRequestSchema, { rideId, snapshot: snapshotOf(get(figures), live.location, live.paused) });
	deps.post('/api/live', toJson(PublishLiveRequestSchema, request, { useProtoFieldName: true })).catch(() => undefined);
}

/** Posts a snapshot of the ride every 5 s while a link is live and the page is online. Returns the stop. */
export function startLive(rideId: string, figures: Readable<LiveFigures>, links: LiveLinks, deps: LiveDeps = browserLive): () => void {
	return deps.every(LIVE_EVERY_MS, () => sendLive(rideId, figures, links, deps));
}

/** Tells the server the ride finished, so its links end 15 minutes later; offline, or failing, FinishRide does it. */
export function endLive(rideId: string, deps: LiveDeps = browserLive): void {
	if (!deps.online()) return;
	deps.post('/api/live/end', { ride_id: rideId }).catch(() => undefined);
}
