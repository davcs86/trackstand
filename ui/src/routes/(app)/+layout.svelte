<!-- tenantkit: generated, do not edit -->
<script lang="ts">
	import { drawerRoutes, navIcons, type NavEntry } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../lib/app.js';
	import { nav } from '../../lib/nav.js';
	import type { Sync } from '../../lib/offline/client.js';
	import SyncHost from '../../lib/offline/SyncHost.svelte';
	import Layout from '../../lib/slots/Layout.svelte';

	let { data, children } = $props();
	let sync = $state<Sync>();

	const own: NavEntry[] = nav;
	const entries = $derived([
		...own.filter((e) => e.permission === undefined || data.permissions.includes(e.permission)),
		{ href: '/account', label: 'Account', icon: navIcons.account },
		...(data.canReadUsers
			? [
					{ href: '/admin/users', label: 'Users', icon: navIcons.users },
					{ href: '/admin/roles', label: 'Roles', icon: navIcons.roles }
				]
			: [])
	]);

	// The kit's own form pages only: drawerRoutes refuses optional and rest parameters, matchers and mixed segments,
	// which the app's own routes may use.
	const drawer = drawerRoutes(
		import.meta.glob([
			'./admin/users/new/+page.svelte',
			'./admin/users/\\[id\\]/password/+page.svelte',
			'./admin/users/\\[id\\]/relink/+page.svelte'
		]),
		'.'
	);
</script>

<!-- The app's shell (lib/slots/Layout.svelte): the kit's AppShell unless the app draws its own. -->
<SyncHost bind:sync userId={data.user.id} />
<Layout {appName} {entries} {drawer} user={data.user} {sync}>
	{@render children()}
</Layout>
