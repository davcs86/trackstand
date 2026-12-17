<script lang="ts">
	import { clone } from '@bufbuild/protobuf';
	import { Alert, Button, PageHeader, Spinner } from '@hom3lab/tenant-kit-ui';
	import { page } from '$app/state';
	import { appName } from '../../../../lib/app.js';
	import { LayoutSchema, type Layout, type Profile } from '../../../../lib/gen/trackstand/v1/profile_pb.js';
	import { offline } from '../../../../lib/offline/client.js';
	import DashboardEditor from '../../../../lib/ride/dashboard/DashboardEditor.svelte';
	import { REPLACED, saveProfile, syncProfile, watchStaleProfile } from '../../../../lib/ride/profile-sync.js';

	// "Edit dashboard" (design § 8) for one ride kind (?kind=static|route): the layout is changed here and kept on this
	// phone with one Save, which the outbox sends as SaveProfile.
	const SAVED = "Saved on this phone. It will be sent when you're back online.";
	const STORAGE = "Couldn't save. This device's storage is not available to this app.";

	const route = $derived(page.url.searchParams.get('kind') === 'route');
	const kindWords = $derived(route ? 'Route rides' : 'Static rides');

	let store = $state<Parameters<typeof saveProfile>[0]>();
	let profile = $state<Profile>();
	let layout = $state<Layout>();
	let ready = $state(false);
	let busy = $state(false);
	let saved = $state(false);
	let replaced = $state(false);
	let failure = $state<string>();

	const layoutOf = (p: Profile | undefined, isRoute: boolean) => {
		const l = isRoute ? p?.routeLayout : p?.staticLayout;
		return l && clone(LayoutSchema, l);
	};

	$effect(() => {
		const isRoute = route;
		let gone = false;
		let unwatch: (() => void) | undefined;
		ready = false;
		saved = false;
		offline().then(
			async (opened) => {
				if (gone || 'reason' in opened) return;
				try {
					profile = (await syncProfile(opened.store))?.profile;
				} catch {
					failure = STORAGE;
				}
				if (gone) return;
				store = opened.store;
				layout = layoutOf(profile, isRoute);
				ready = true;
				// Another device saved settings first: the server's are shown, and the edits here go.
				unwatch = watchStaleProfile(opened, (kept) => {
					profile = kept.profile;
					layout = layoutOf(kept.profile, isRoute);
					saved = false;
					replaced = true;
				});
			},
			() => undefined
		);
		return () => {
			gone = true;
			unwatch?.();
		};
	});

	async function save() {
		if (!store || !profile || !layout || busy) return;
		busy = true;
		failure = undefined;
		replaced = false;
		const next: Profile = route ? { ...profile, routeLayout: layout } : { ...profile, staticLayout: layout };
		try {
			await saveProfile(store, next);
			profile = next;
			saved = true;
		} catch {
			failure = STORAGE;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Edit dashboard · {appName}</title>
</svelte:head>

<PageHeader title="Edit dashboard" description={kindWords} />

<div class="grid gap-4 xl:mx-auto xl:w-[448px]">
	<nav aria-label="Ride kind" class="flex gap-4">
		<a href="/dashboard/edit?kind=static" aria-current={route ? undefined : 'page'} class="flex min-h-11 items-center font-semibold underline">Static rides</a>
		<a href="/dashboard/edit?kind=route" aria-current={route ? 'page' : undefined} class="flex min-h-11 items-center font-semibold underline">Route rides</a>
	</nav>
	{#if !ready}
		<Spinner />
	{:else}
		{#if replaced}
			<Alert.Root><Alert.Description>{REPLACED}</Alert.Description></Alert.Root>
		{/if}
		{#if saved}
			<Alert.Root><Alert.Description>{SAVED}</Alert.Description></Alert.Root>
		{/if}
		{#if failure}
			<Alert.Root variant="destructive"><Alert.Description>{failure}</Alert.Description></Alert.Root>
		{/if}
		{#if !layout}
			<Alert.Root><Alert.Description>Connect once to load your settings.</Alert.Description></Alert.Root>
		{:else}
			<DashboardEditor bind:layout />
			<Button disabled={busy} onclick={save}>Save</Button>
		{/if}
		<a href="/ride" class="flex min-h-11 items-center font-semibold underline">Back to the ride screen</a>
	{/if}
</div>
