<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AppShell, SyncStatus, type DrawerRoutes, type NavEntry } from '@hom3lab/tenant-kit-ui';
	import type { Sync } from '../offline/client.js';
	import { rideActive } from '../ride/active.js';

	// The shell around every signed-in page (routes/(app)), drawn by the kit's layout. It is handed the app's name, the
	// navigation (the kit's entries, then lib/nav.ts), the kit's pages a data-drawer link opens in a sheet, and the
	// signed-in user, and, once the page runs, the outbox's sync: its status and the sign-out that keeps unsent
	// changes. The (offline) pages draw it too, with no drawer and no roles. This default draws the kit's AppShell;
	// draw the app's own here instead.
	let {
		appName,
		entries,
		drawer,
		sync,
		children
	}: {
		appName: string;
		entries: NavEntry[];
		drawer?: DrawerRoutes;
		user: { username: string; roles: string[] };
		sync?: Sync;
		children: Snippet;
	} = $props();
</script>

<AppShell {appName} {entries} {drawer} onSignOut={sync?.signOut}>
	<!-- The kit's phone header row does not wrap: the name shrinks beside the sync status. Remove when the kit wraps it. -->
	{#snippet header()}
		<a href="/" class="flex min-h-11 min-w-0 items-center text-base font-bold [overflow-wrap:anywhere] md:hidden">
			{appName}
		</a>
	{/snippet}
	{#snippet actions()}
		<!-- A sign-in would leave the ride screen (design § 3 "Session"): while a ride is open it waits. -->
		{#if sync}
			<SyncStatus
				status={sync.status}
				href={sync.href}
				deferSignIn={$rideActive ? "Sign in after your ride. It's saved on this phone." : undefined}
			/>
		{/if}
	{/snippet}
	{@render children()}
</AppShell>
