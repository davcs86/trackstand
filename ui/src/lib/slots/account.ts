import type { AccountSection } from '../account-sections.js';
import { devicesSection } from '../devices-section.js';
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
		visible: (user) => user.permissions.includes('share:write')
	},
	devicesSection
];
