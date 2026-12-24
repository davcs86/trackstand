import { clone, create } from '@bufbuild/protobuf';
import { fail } from '@sveltejs/kit';
import { PrivacySchema, ProfileSchema } from '../gen/trackstand/v1/profile_pb.js';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb.js';
import type { AccountSection } from '../account-sections.js';
import { devicesSection } from '../devices-section.js';
import { isStale, parsePrivacy, refusalMessage, STALE, versionFrom, versionOf } from '../ride/profile-form.js';
import PrivacySection from './PrivacySection.svelte';

export type { AccountSection };

/**
 * The sections of the account page after the kit's own cards, in order (AccountSection, lib/account-sections.ts): the
 * app's Sharing privacy, then the kit's list of signed-in devices.
 */
export const sections: AccountSection[] = [
	{
		// Design § 9: only people who can share see it; its actions answer 404 to anyone else.
		id: 'privacy',
		title: 'Sharing privacy',
		component: PrivacySection,
		visible: (user) => user.permissions.includes('share:write'),
		load: async (_event, api) => {
			const { profile } = await api.service(TrackstandService).getProfile({});
			return {
				version: versionOf(profile?.updatedAt),
				startHideM: profile?.privacy?.startHideM ?? 500,
				endHideM: profile?.privacy?.endHideM ?? 500,
				linkExpiryH: profile?.privacy?.linkExpiryH ?? 24
			};
		},
		actions: {
			// One SaveProfile from the version the form started from; the rest of the profile as the API holds it. Straight
			// to the API (online and server-rendered), so the phone's profile is refetched at its next online start.
			save: async (event, api) => {
				const form = await event.request.formData();
				const service = api.service(TrackstandService);
				const current = (await service.getProfile({})).profile ?? create(ProfileSchema);
				const { privacy, errors } = parsePrivacy(form);
				if (Object.keys(errors).length > 0) {
					return fail(400, { errors, values: Object.fromEntries([...form.entries()].filter(([k]) => k !== 'version').map(([k, v]) => [k, String(v)])) });
				}
				const profile = clone(ProfileSchema, current);
				profile.privacy = create(PrivacySchema, privacy);
				try {
					await service.saveProfile({ profile, baseUpdatedAt: versionFrom(form.get('version')) });
				} catch (err) {
					if (isStale(err)) return fail(409, { stale: STALE });
					const refused = refusalMessage(err);
					if (refused) return fail(400, { refused, values: Object.fromEntries([...form.entries()].filter(([k]) => k !== 'version').map(([k, v]) => [k, String(v)])) });
					throw err;
				}
				return { saved: true };
			}
		}
	},
	devicesSection
];
