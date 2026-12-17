<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AppShell, SyncStatus, type DrawerRoutes, type NavEntry } from '@hom3lab/tenant-kit-ui';
	import type { Sync } from '../offline/client.js';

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
	{#snippet actions()}
		{#if sync}<SyncStatus status={sync.status} href={sync.href} />{/if}
	{/snippet}
	{@render children()}
</AppShell>
