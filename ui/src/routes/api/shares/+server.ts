import { ListSharesResponseSchema, MintShareRequestSchema, MintShareResponseSchema } from '../../../lib/gen/trackstand/v1/shares_pb.js';
import { answer, messageJson, readMessage, rideId, rides } from '../../../lib/server/json.js';
import type { RequestHandler } from './$types';

// Mints a link; the answer holds the token, which no later call returns. Not logged, not cached.
export const POST: RequestHandler = (event) =>
	answer(async () => {
		const request = await readMessage(event, MintShareRequestSchema);
		return messageJson(MintShareResponseSchema, await rides(event).mintShare(request));
	});

// The live links of ?ride=<id>, without their tokens.
export const GET: RequestHandler = (event) =>
	answer(async () =>
		messageJson(ListSharesResponseSchema, await rides(event).listShares({ rideId: rideId(event.url.searchParams.get('ride') ?? '') }))
	);
