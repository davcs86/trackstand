import { toHttpError } from '@hom3lab/tenant-kit-server';
import { fail, redirect } from '@sveltejs/kit';
import { rideId, rides } from '../../../../../lib/server/json.js';
import type { Actions, PageServerLoad } from './$types';

const MAX_NAME = 100;

export const load: PageServerLoad = async (event) => {
	const id = rideId(event.params.id);
	try {
		const { ride } = await rides(event).getRide({ rideId: id });
		return { id, name: ride?.name ?? '' };
	} catch (err) {
		throw toHttpError(err);
	}
};

export const actions: Actions = {
	rename: async (event) => {
		const id = rideId(event.params.id);
		const name = String((await event.request.formData()).get('name') ?? '').trim();
		if (name === '') return fail(400, { name, error: 'Enter a name' });
		if ([...name].length > MAX_NAME) return fail(400, { name, error: `Use ${MAX_NAME} characters or fewer` });
		try {
			await rides(event).renameRide({ rideId: id, name });
		} catch (err) {
			throw toHttpError(err);
		}
		redirect(303, `/history/${id}`);
	}
};
