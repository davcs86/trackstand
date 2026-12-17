import { PublishLiveRequestSchema } from '../../../lib/gen/trackstand/v1/shares_pb.js';
import { answer, noContent, readMessage, rides } from '../../../lib/server/json.js';
import type { RequestHandler } from './$types';

// One live snapshot of the ride in progress.
export const POST: RequestHandler = (event) =>
	answer(async () => {
		await rides(event).publishLive(await readMessage(event, PublishLiveRequestSchema));
		return noContent();
	});
