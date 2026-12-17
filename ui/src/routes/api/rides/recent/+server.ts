import { ListRidesResponseSchema } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
import { answer, messageJson, rides } from '../../../../lib/server/json.js';
import type { RequestHandler } from './$types';

// The newest 20 rides as ListRides returns them (it cannot filter; a ride still recording is among them).
export const GET: RequestHandler = (event) =>
	answer(async () => messageJson(ListRidesResponseSchema, await rides(event).listRides({ pageSize: 20 })));
