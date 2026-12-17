import { toHttpError } from '@hom3lab/tenant-kit-server';
import { TrackstandService } from '../../../lib/gen/trackstand/v1/trackstand_pb.js';
import { server } from '../../../lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	try {
		const res = await server().api.forRequest(event).service(TrackstandService).listItems({});
		return { items: res.items.map(({ id, title }) => ({ id, title })) };
	} catch (err) {
		throw toHttpError(err);
	}
};
