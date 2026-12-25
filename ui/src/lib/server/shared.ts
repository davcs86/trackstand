import { timestampDate } from '@bufbuild/protobuf/wkt';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { error, type RequestEvent } from '@sveltejs/kit';
import { RideStatus } from '../gen/trackstand/v1/rides_pb.js';
import { NoTrackReason, SnapshotState } from '../gen/trackstand/v1/shares_pb.js';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb.js';
import { server } from './api.js';
import { mapTileUrl } from './map.js';

/** Why there is no track to show; unset while its hidden start and end may be all there is so far. */
const NO_TRACK: Partial<Record<NoTrackReason, 'no position yet' | 'hidden' | 'no fix'>> = {
	[NoTrackReason.NO_POSITION_YET]: 'no position yet',
	[NoTrackReason.HIDDEN]: 'hidden',
	[NoTrackReason.NO_FIX]: 'no fix'
};

// A shared ride as /share shows it (design § 9), for the page and for its own refresh. Anyone with the link reads it:
// the anonymous client only, and only the public GetSharedRide. Every link that cannot be shown is one 404, the same
// whatever the cause. The token is read from the query and goes nowhere else: not into the answer, an error or a log.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const GONE = 'This link has ended, or it never existed';

export async function sharedView(event: RequestEvent) {
	const token = event.url.searchParams.get('t') ?? '';
	if (!TOKEN.test(token)) error(404, GONE);
	let got;
	try {
		got = await server().api.anonymous().service(TrackstandService).getSharedRide({ token });
	} catch (err) {
		const failure = toHttpError(err);
		if (failure.status === 404 || failure.status === 400) error(404, GONE);
		throw failure;
	}
	const s = got.snapshot;
	return {
		// The server's clock when this was read: the page measures the snapshot's age against it, not the viewer's.
		renderedAt: Date.now(),
		riderName: got.riderName,
		kind: got.kind,
		finished: got.status === RideStatus.FINISHED,
		finishedAt: got.finishedAt ? timestampDate(got.finishedAt).getTime() : undefined,
		withLocation: got.withLocation,
		snapshotAt: got.snapshotAt ? timestampDate(got.snapshotAt).getTime() : undefined,
		// The last second recorded; unset while the ride is recorded, and from a phone that does not say which it is.
		pausedSince:
			s?.state === SnapshotState.PAUSED && got.startedAt ? timestampDate(got.startedAt).getTime() + s.tMs : undefined,
		snapshot: s
			? { rideTimeS: s.rideTimeS, distanceM: s.distanceM, speed: s.speed, hr: s.hr, cadence: s.cadence, power: s.power }
			: undefined,
		noTrack: NO_TRACK[got.noTrackReason],
		track: got.track.map((p) => ({ lat: p.lat, lon: p.lon, breakBefore: p.breakBefore })),
		tileUrl: got.withLocation ? mapTileUrl() : ''
	};
}

export type SharedView = Awaited<ReturnType<typeof sharedView>>;
