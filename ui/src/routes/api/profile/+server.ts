import { create } from '@bufbuild/protobuf';
import { ProfileSchema } from '../../../lib/gen/trackstand/v1/profile_pb.js';
import { answer, messageJson, rides } from '../../../lib/server/json.js';
import type { RequestHandler } from './$types';

// The rider's profile as protobuf JSON, updated_at included (unset until the first save), for the offline screens.
export const GET: RequestHandler = (event) =>
	answer(async () => {
		const res = await rides(event).getProfile({});
		return messageJson(ProfileSchema, res.profile ?? create(ProfileSchema));
	});
