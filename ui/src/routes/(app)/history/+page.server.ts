import { timestampDate } from '@bufbuild/protobuf/wkt';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { Units } from '../../../lib/gen/trackstand/v1/profile_pb.js';
import { RideStatus } from '../../../lib/gen/trackstand/v1/rides_pb.js';
import { periodLabel, periodsOf } from '../../../lib/ride/history.js';
import { rides } from '../../../lib/server/json.js';
import type { PageServerLoad } from './$types';

const PAGE = 20;
// The newest periods only: the list of totals stays short however long the history is.
const WEEKS = 8;
const MONTHS = 12;

export const load: PageServerLoad = async (event) => {
	const after = event.url.searchParams.get('after') ?? '';
	try {
		const api = rides(event);
		const [list, totals, profile] = await Promise.all([
			api.listRides({ pageSize: PAGE, pageToken: after }),
			api.getRideTotals({}),
			api.getProfile({})
		]);
		const now = periodsOf(Date.now());
		const total = (t: (typeof totals.weeks)[number]) => ({
			period: t.period,
			label: periodLabel(t.period, now),
			rideCount: t.rideCount,
			distanceM: t.distanceM,
			movingS: t.movingS
		});
		return {
			units: profile.profile?.units === Units.IMPERIAL ? ('imperial' as const) : ('metric' as const),
			rides: list.rides.map((r) => ({
				id: r.id,
				kind: r.kind,
				name: r.name,
				startedAt: r.startedAt ? timestampDate(r.startedAt).getTime() : 0,
				recording: r.status !== RideStatus.FINISHED,
				summary: r.summary && { hasDistance: r.summary.hasDistance, distanceM: r.summary.distanceM, elapsedS: r.summary.elapsedS }
			})),
			next: list.nextPageToken,
			first: after === '',
			now: [
				{ title: 'This week', total: totals.weeks.find((t) => t.period === now.week) },
				{ title: 'This month', total: totals.months.find((t) => t.period === now.month) }
			].map(({ title, total }) => ({ title, distanceM: total?.distanceM ?? 0, movingS: total?.movingS ?? 0 })),
			weeks: totals.weeks.slice(0, WEEKS).map(total),
			months: totals.months.slice(0, MONTHS).map(total)
		};
	} catch (err) {
		throw toHttpError(err);
	}
};
