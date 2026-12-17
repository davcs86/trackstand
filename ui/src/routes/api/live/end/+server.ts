import { EndLiveRequestSchema } from '../../../../lib/gen/trackstand/v1/shares_pb.js';
import { answer, noContent, readMessage, rides } from '../../../../lib/server/json.js';
import type { RequestHandler } from './$types';

// Ends the ride's live sharing.
export const POST: RequestHandler = (event) =>
	answer(async () => {
		await rides(event).endLive(await readMessage(event, EndLiveRequestSchema));
		return noContent();
	});
