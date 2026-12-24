import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Home is no page of its own: each person starts where their work is.
export const load: PageServerLoad = async ({ parent }) => {
	const { permissions, canReadUsers } = await parent();
	redirect(303, permissions.includes('ride:write') ? '/ride' : canReadUsers ? '/admin/users' : '/account');
};
