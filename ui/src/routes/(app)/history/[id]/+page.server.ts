import { timestampDate } from '@bufbuild/protobuf/wkt';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { error, redirect } from '@sveltejs/kit';
import { Units } from '../../../../lib/gen/trackstand/v1/profile_pb.js';
import { RideStatus } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
import { zoneTimes } from '../../../../lib/ride/history.js';
import { rideId, rides } from '../../../../lib/server/json.js';
import { mapTileUrl } from '../../../../lib/server/map.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const id = rideId(event.params.id);
	// The tile server must see the site's origin as the Referer, never this page's path (design § 7).
	event.setHeaders({ 'referrer-policy': 'strict-origin-when-cross-origin' });
	let got: Awaited<ReturnType<ReturnType<typeof rides>['getRide']>>;
	let profile: Awaited<ReturnType<ReturnType<typeof rides>['getProfile']>>;
	try {
		const api = rides(event);
		[got, profile] = await Promise.all([api.getRide({ rideId: id }), api.getProfile({})]);
	} catch (err) {
		throw toHttpError(err);
	}
	const ride = got.ride;
	if (!ride) error(404, 'That no longer exists');
	const s = ride.summary;
	return {
		id: ride.id,
		kind: ride.kind,
		name: ride.name,
		startedAt: ride.startedAt ? timestampDate(ride.startedAt).getTime() : 0,
		recording: ride.status !== RideStatus.FINISHED,
		units: profile.profile?.units === Units.IMPERIAL ? ('imperial' as const) : ('metric' as const),
		summary:
			ride.status === RideStatus.FINISHED && s
				? {
						distanceM: s.distanceM,
						elapsedS: s.elapsedS,
						movingS: s.movingS,
						avgSpeed: s.avgSpeed,
						maxSpeed: s.maxSpeed,
						avgHr: s.avgHr,
						maxHr: s.maxHr,
						avgCadence: s.avgCadence,
						maxCadence: s.maxCadence,
						avgPower: s.avgPower,
						maxPower: s.maxPower,
						ascentM: s.ascentM,
						energyKj: s.energyKj,
						hasDistance: s.hasDistance,
						hasHr: s.hasHr,
						hasCadence: s.hasCadence,
						hasPower: s.hasPower,
						hasAscent: s.hasAscent
					}
				: undefined,
		zones:
			ride.status === RideStatus.FINISHED && s?.hasHr
				? zoneTimes(got.settings?.zoneFloors ?? [], s.zoneS)
				: [],
		chart: got.chart.map((p) => ({ t: p.tS, speed: p.speed, hr: p.hr, cadence: p.cadence, power: p.power })),
		tileUrl: mapTileUrl(),
		track: got.track.map((p) => ({ lat: p.lat, lon: p.lon, unrecordedBefore: p.unrecordedBefore }))
	};
};

export const actions: Actions = {
	// Deleting cannot be undone, so it is confirmed first: with JavaScript in a dialog, which posts confirmed=yes;
	// without it, a post without confirmed comes back asking.
	delete: async (event) => {
		const id = rideId(event.params.id);
		if ((await event.request.formData()).get('confirmed') !== 'yes') return { action: 'delete' as const, confirm: true };
		try {
			await rides(event).deleteRide({ rideId: id });
		} catch (err) {
			const refused = toHttpError(err);
			// Gone already is done: a second Delete, or the first one's answer was lost.
			if (refused.status !== 404) throw refused;
		}
		redirect(303, '/history');
	}
};
