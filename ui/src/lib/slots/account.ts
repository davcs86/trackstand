import type { AccountSection } from '../account-sections.js';
import { TrackstandService } from '../gen/trackstand/v1/trackstand_pb.js';
import { devicesSection } from '../devices-section.js';
import { versionOf } from '../ride/profile-form.js';
import PrivacySection from './PrivacySection.svelte';

export type { AccountSection };

/**
 * The sections of the account page after the kit's own cards, in order (AccountSection, lib/account-sections.ts): the
 * way to the app's Sharing privacy, then the kit's list of signed-in devices.
 */
export const sections: AccountSection[] = [
	{
		id: 'privacy',
		title: 'Sharing privacy',
		component: PrivacySection,
		visible: (user) => user.permissions.includes('share:write'),
		// Read by the card of the version before only, on a page that was open at the deploy: goes with the next version.
		load: async (_event, api) => {
			const { profile } = await api.service(TrackstandService).getProfile({});
			return {
				version: versionOf(profile?.updatedAt),
				startHideM: profile?.privacy?.startHideM ?? 500,
				endHideM: profile?.privacy?.endHideM ?? 500,
				linkExpiryH: profile?.privacy?.linkExpiryH ?? 24
			};
		}
	},
	devicesSection
];
