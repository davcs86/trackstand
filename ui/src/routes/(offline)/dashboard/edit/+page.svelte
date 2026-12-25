<script lang="ts">
	import { clone, equals } from '@bufbuild/protobuf';
	import { Alert, Button, Page, PageHeader, Spinner, toast } from '@hom3lab/tenant-kit-ui';
	import { page } from '$app/state';
	import { appName } from '../../../../lib/app.js';
	import { LayoutSchema, Units, type Layout, type Profile } from '../../../../lib/gen/trackstand/v1/profile_pb.js';
	import { RideKind } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
	import { hold, offline } from '../../../../lib/offline/client.js';
	import DashboardEditor from '../../../../lib/ride/dashboard/DashboardEditor.svelte';
	import { exampleContext } from '../../../../lib/ride/dashboard/example.js';
	import { ProfileChanged, REPLACED, saveProfile, syncProfile, watchStaleProfile } from '../../../../lib/ride/profile-sync.js';

	// "Edit dashboard" (design § 8) for one ride kind (?kind=static|route): the layout is changed here and kept on this
	// phone with one Save, which the outbox sends as SaveProfile.
	const SAVED = 'Saved on this phone. It will be sent when you’re back online.';
	/** No cause: the shell's alert gives it (PATTERNS P15). */
	const FAILED = 'Couldn’t save.';
	const NOT_LOADED = 'Couldn’t load your settings.';

	const route = $derived(page.url.searchParams.get('kind') === 'route');
	const kindWords = $derived(route ? 'Route rides' : 'Static rides');

	let store = $state<Parameters<typeof saveProfile>[0]>();
	let profile = $state<Profile>();
	let layout = $state<Layout>();
	let ready = $state(false);
	let busy = $state(false);
	let replaced = $state(false);
	let failure = $state<string>();

	const example = $derived(
		exampleContext(profile?.units === Units.IMPERIAL ? 'imperial' : 'metric', route ? RideKind.ROUTE : RideKind.STATIC)
	);

	const layoutOf = (p: Profile | undefined, isRoute: boolean) => {
		const l = isRoute ? p?.routeLayout : p?.staticLayout;
		return l && clone(LayoutSchema, l);
	};

	$effect(() => {
		const isRoute = route;
		let gone = false;
		let unwatch: (() => void) | undefined;
		ready = false;
		offline().then(
			async (opened) => {
				if (gone || 'reason' in opened) return;
				try {
					profile = (await syncProfile(opened.store))?.profile;
				} catch {
					failure = NOT_LOADED;
				}
				if (gone) return;
				store = opened.store;
				layout = layoutOf(profile, isRoute);
				ready = true;
				// Another device saved settings first: the server's are shown, and the edits here go.
				unwatch = watchStaleProfile(opened, (kept) => replace(kept.profile, isRoute));
			},
			() => undefined
		);
		return () => {
			gone = true;
			unwatch?.();
		};
	});

	// An update reloads the page, and the edits would go with it.
	const edited = $derived.by(() => {
		const stored = layoutOf(profile, route);
		return layout !== undefined && stored !== undefined && !equals(LayoutSchema, layout, stored);
	});
	$effect(() => {
		if (edited) return hold();
	});

	function replace(by: Profile, isRoute: boolean) {
		profile = by;
		layout = layoutOf(by, isRoute);
		replaced = true;
	}

	async function save() {
		if (!store || !profile || !layout || busy) return;
		busy = true;
		failure = undefined;
		replaced = false;
		const isRoute = route;
		try {
			profile = await saveProfile(store, profile, isRoute ? { routeLayout: layout } : { staticLayout: layout });
			toast(SAVED);
		} catch (e) {
			// Another tab saved this dashboard first.
			if (e instanceof ProfileChanged) replace(e.kept, isRoute);
			else failure = FAILED;
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Edit dashboard · {appName}</title>
</svelte:head>

<Page.Root width="form">
	<PageHeader title="Edit dashboard" description={kindWords} />

	<Page.Main>
		<!-- The kit's Tabs look, on links. -->
		<nav aria-label="Ride kind" class="flex w-full gap-1 rounded-(--radius-control) bg-muted p-1">
			{@render tab('static', 'Static rides', !route)}
			{@render tab('route', 'Route rides', route)}
		</nav>
		{#if !ready}
			<Spinner />
		{:else}
			{#if replaced}
				<Alert.Root><Alert.Description>{REPLACED}</Alert.Description></Alert.Root>
			{/if}
			{#if !layout}
				{@render failed()}
				{#if !failure}
					<Alert.Root><Alert.Description>Connect once to load your settings.</Alert.Description></Alert.Root>
				{/if}
			{:else}
				<DashboardEditor bind:layout {example} />
				{@render failed()}
				<Button disabled={busy} onclick={save}>Save</Button>
			{/if}
			<a href="/ride" class="flex min-h-11 items-center font-semibold underline">Back to the ride screen</a>
		{/if}
	</Page.Main>
</Page.Root>

{#snippet failed()}
	{#if failure}
		<Alert.Root variant="destructive"><Alert.Description>{failure}</Alert.Description></Alert.Root>
	{/if}
{/snippet}

{#snippet tab(kind: string, words: string, current: boolean)}
	<a
		href="/dashboard/edit?kind={kind}"
		aria-current={current ? 'page' : undefined}
		class="flex min-h-(--target-min) min-w-0 flex-1 items-center justify-center rounded-(--radius-compact) border px-3 text-(length:--font-size-secondary) font-(--control-weight) {current
			? 'border-input bg-card text-card-foreground shadow-sm'
			: 'border-transparent text-muted-foreground'}">{words}</a
	>
{/snippet}
