<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { AlertDialog, AppShell, Button, drawerRoutes, SyncStatus, type DrawerRoutes, type NavEntry } from '@hom3lab/tenant-kit-ui';
	import { writeIdentity } from '@hom3lab/tenant-kit-ui/offline';
	import { nav } from '../nav.js';
	import { offline, postSignOut, type NoIdentity, type Offline, type Sync } from '../offline/client.js';
	import { rideActive } from '../ride/active.js';
	import { isUploaded, type RideRow } from '../ride/chunks.js';
	import { goOn } from '../ride/go-on.js';
	import { ELSEWHERE, rideLock } from '../ride/lock.js';
	import { PHONE, setRideShell, SIGN_IN_AFTER } from '../ride/screen.js';
	import { deleteRide } from '../ride/shares.js';
	import { ANSWER_MS, unfinishedRide, within, type Unfinished } from '../ride/sign-out.js';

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

	// A ride on a phone has the whole window (routes/(offline)/ride).
	const phone = new MediaQuery(PHONE);
	const bare = $derived($rideActive && phone.current && page.url.pathname === '/ride');
	setRideShell({
		get sync() {
			return sync;
		},
		get bare() {
			return bare;
		}
	});

	/** The pages of the rides on this phone. */
	const HERE = ['/ride', '/rides'];
	/** A ride is on this phone alone: somebody who is no longer a rider still has to reach it. */
	let unsent = $state(false);
	$effect(() => {
		// Each upload and each delete moves the status.
		if (!sync?.status || HERE.every((href) => entries.some((e) => e.href === href))) return;
		let gone = false;
		void anyUnsent()
			.then((any) => gone || (unsent = any))
			.catch(() => undefined);
		return () => {
			gone = true;
		};
	});
	const shown = $derived.by(() => {
		const has = (href: string) => entries.some((e) => e.href === href);
		if (!unsent || HERE.every(has)) return entries;
		const own = nav.filter((e) => HERE.includes(e.href) || has(e.href));
		return [...own, ...entries.filter((e) => !own.some((o) => o.href === e.href))];
	});

	// The app's own pages that open in a sheet, after the kit's.
	const own = drawerRoutes(import.meta.glob('../../routes/(app)/history/\\[id\\]/rename/+page.svelte'), '../../routes');
	const sheets = $derived(drawer && { match: (path: string) => drawer.match(path) ?? own.match(path) });

	// SvelteKit would show the answer a sheet was opened with at its next opening too: it is dropped once the sheet is
	// open. Nothing is loaded by it. The kit does this from 1.10.0 on.
	$effect(() => {
		if ((page.state as { drawer?: unknown }).drawer) void invalidate(() => false, true);
	});

	// On whichever page the load ended a ride: it goes on there.
	$effect(() => {
		void opened().then((o) => o && goOn(o));
	});

	const HIDE_MS = 1_000;

	// Over a ride that has the whole window a toast stands on its figures: above Pause and Finish, and beside them when
	// the phone is turned. Important: svelte-sonner's own places are in no layer.
	const TOASTS = [
		'[&_[data-sonner-toaster]]:bottom-[calc(max(12px,env(safe-area-inset-bottom))+var(--control-height-lg)+8px)]!',
		'landscape:[&_[data-sonner-toaster]]:bottom-[max(12px,env(safe-area-inset-bottom))]!',
		'landscape:[&_[data-sonner-toaster]]:left-[max(16px,env(safe-area-inset-left))]!',
		'landscape:[&_[data-sonner-toaster]]:right-[calc(max(16px,env(safe-area-inset-right))+9rem+16px)]!',
		'landscape:[&_[data-sonner-toaster]]:w-auto! landscape:[&_[data-sonner-toaster]]:transform-none!',
		'landscape:[&_[data-sonner-toast]]:w-full!'
	].join(' ');

	/** The ride a sign-out would delete: open on this page, or as unfinishedRide finds it. */
	let ride = $state<{ why: 'here' | 'silent' } | Unfinished>({ why: 'here' });
	let asking = $state(false);
	let deleting = $state(false);

	const sentences = {
		here: 'This ride is not finished yet. Finish it, then sign out.',
		left: 'A ride on this phone was not finished. Finish it, then sign out.',
		elsewhere: ELSEWHERE,
		unreadable: 'If you sign out, it is deleted from this phone.',
		unsent: 'A ride on this phone was not uploaded. Send it again or delete it, then sign out.',
		// The kit's words, asked here because its own sign-out does not hide what stays on the phone.
		silent:
			'What is saved on this device can’t be read, so there may be changes that have not been sent to your account yet. They stay on this device.'
	};
	const titles = { unreadable: 'This ride can’t be finished.', unsent: 'Send your ride first', silent: 'Sign out?' };
	const title = $derived(ride.why in titles ? titles[ride.why as keyof typeof titles] : 'Finish your ride first');

	/** The signed-in person's store, or none. */
	async function opened() {
		const o = await offline().catch(() => undefined);
		return o === undefined || 'reason' in o ? undefined : o;
	}

	async function anyUnsent() {
		const o = await opened();
		if (!o) return false;
		for (const row of await o.store.list<RideRow>('rides')) if (!(await isUploaded(o.store, row))) return true;
		return false;
	}

	function ask(about: typeof ride) {
		ride = about;
		asking = true;
	}

	async function signOut() {
		if ($rideActive) return ask({ why: 'here' });
		// Twice: offline() waits for the server first.
		const o = await within<Offline | NoIdentity | 'silent'>(offline(), 2 * ANSWER_MS, 'silent');
		if (o === 'silent') return ask({ why: o });
		if ('reason' in o) return postSignOut();
		const found = await unfinishedRide(o.store, rideLock(o.identity.userId));
		if (found) return ask(found === 'silent' ? { why: found } : found);
		await kitSignOut();
	}

	/** Asks about what waits to be sent. The page has it only once SyncHost's own look at the store is over. */
	async function kitSignOut() {
		for (const end = Date.now() + ANSWER_MS; !sync && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
		if (sync) sync.signOut();
		else ask({ why: 'silent' });
	}

	/** A silent store is left as it is, and without the identity it opens only once its rider signs in again. */
	async function hideAndSignOut() {
		await within(writeIdentity(appName, null), HIDE_MS, undefined);
		postSignOut();
	}

	async function deleteAndSignOut() {
		if (ride.why !== 'unreadable' || deleting) return;
		const { id } = ride;
		deleting = true;
		try {
			const o = await opened();
			if (o) await deleteRide(o.store, id);
		} catch {
			// A store that refuses the delete keeps everything, as the kit's sign-out does.
			asking = deleting = false;
			return kitSignOut();
		}
		asking = deleting = false;
		await signOut();
	}
</script>

<div class="contents {bare ? TOASTS : ''}">
	<AppShell {appName} entries={shown} {bare} drawer={sheets} onSignOut={signOut}>
		{#snippet actions()}
			<!-- A sign-in would leave the ride screen (design § 3 "Session"): while a ride is open it waits. -->
			{#if sync}
				<SyncStatus
					status={sync.status}
					href={sync.href}
					onopen={sync.open}
					deferSignIn={$rideActive ? SIGN_IN_AFTER : undefined}
				/>
			{/if}
		{/snippet}
		{@render children()}
	</AppShell>
</div>

<AlertDialog.Root bind:open={asking}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			<AlertDialog.Description>{sentences[ride.why]}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			{#if ride.why === 'unreadable'}
				<Button variant="destructive" disabled={deleting} onclick={deleteAndSignOut}>Delete it and sign out</Button>
			{:else if ride.why === 'silent'}
				<AlertDialog.Action onclick={hideAndSignOut}>Sign out</AlertDialog.Action>
			{:else if ride.why !== 'elsewhere'}
				<Button href={ride.why === 'unsent' ? '/rides' : '/ride'} onclick={() => (asking = false)}>Go to the ride</Button>
			{/if}
			<AlertDialog.Cancel>{ride.why === 'silent' ? 'Stay' : 'Cancel'}</AlertDialog.Cancel>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
