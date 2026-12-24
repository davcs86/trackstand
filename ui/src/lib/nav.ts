import Bike from '@lucide/svelte/icons/bike';
import Clock from '@lucide/svelte/icons/clock';
import Settings from '@lucide/svelte/icons/settings';
import Smartphone from '@lucide/svelte/icons/smartphone';
import type { NavEntry } from '@hom3lab/tenant-kit-ui';

/** The app's own entries in the main navigation, before the kit's; each with what a person needs to use it. */
export const nav: NavEntry[] = [
	{ href: '/ride', label: 'Ride', icon: Bike, primary: true, permission: 'ride:write' },
	{ href: '/history', label: 'History', icon: Clock, primary: true, permission: 'ride:read' },
	{ href: '/rides', label: 'On this phone', icon: Smartphone, permission: 'ride:read' },
	{ href: '/settings', label: 'Settings', icon: Settings, primary: true, permission: 'profile:write' }
];
