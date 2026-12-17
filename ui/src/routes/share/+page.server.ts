import { timestampDate } from '@bufbuild/protobuf/wkt';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { error } from '@sveltejs/kit';
import { RideStatus } from '../../lib/gen/trackstand/v1/rides_pb.js';
import { TrackstandService } from '../../lib/gen/trackstand/v1/trackstand_pb.js';
import { server } from '../../lib/server/api.js';
import { mapTileUrl } from '../../lib/server/map.js';
import type { PageServerLoad } from './$types';

// The viewer of a shared ride (design § 9), open to anyone with the link: the anonymous client only, and only the
// public GetSharedRide. Every link that cannot be shown gets one 404, the same whatever the cause. The token is read
// from the query and goes nowhere else: not into the page, an error or a log. lib/slots/handle.ts sets the headers
// every answer of /share carries (Referrer-Policy, noindex, no-store).
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const GONE = 'This link has ended, or it never existed';
const REFRESH_S = 15;

export const load: PageServerLoad = async (event) => {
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
	// Without JavaScript the page reloads itself; with it, the page's own script refreshes every 5 s.
	event.setHeaders({ refresh: String(REFRESH_S) });
	const s = got.snapshot;
	return {
		renderedAt: Date.now(),
		riderName: got.riderName,
		kind: got.kind,
		finished: got.status === RideStatus.FINISHED,
		withLocation: got.withLocation,
		snapshotAt: got.snapshotAt ? timestampDate(got.snapshotAt).getTime() : undefined,
		snapshot: s
			? { rideTimeS: s.rideTimeS, distanceM: s.distanceM, speed: s.speed, hr: s.hr, cadence: s.cadence, power: s.power }
			: undefined,
		track: got.track.map((p) => ({ lat: p.lat, lon: p.lon, breakBefore: p.breakBefore })),
		tileUrl: got.withLocation ? mapTileUrl() : ''
	};
};
