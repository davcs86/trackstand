import { create } from '@bufbuild/protobuf';
import { ListRidesResponseSchema, RideStatus } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
import { answer, messageJson, rides } from '../../../../lib/server/json.js';
import type { RequestHandler } from './$types';

const SHOWN = 20;

// The newest finished rides, at most 20, as summaries (a ride still recording has none). ListRides cannot filter, so
// it is asked for its largest page and the recording ones are dropped here.
export const GET: RequestHandler = (event) =>
	answer(async () => {
		const res = await rides(event).listRides({ pageSize: 50 });
		const finished = res.rides.filter((r) => r.status === RideStatus.FINISHED).slice(0, SHOWN);
		return messageJson(ListRidesResponseSchema, create(ListRidesResponseSchema, { rides: finished }));
	});
