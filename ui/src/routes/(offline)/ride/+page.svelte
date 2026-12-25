<script lang="ts">
	import {
		Alert,
		AlertDialog,
		Button,
		Card,
		clock,
		EmptyState,
		FormActions,
		Page,
		PageHeader,
		RadioGroup,
		Sheet,
		Spinner,
		SyncStatus,
		toast,
		Toggle,
		when,
		type ButtonSize
	} from '@hom3lab/tenant-kit-ui';
	import { tick } from 'svelte';
	import { get, readable } from 'svelte/store';
	import { appName } from '../../../lib/app.js';
	import { Units, type Profile } from '../../../lib/gen/trackstand/v1/profile_pb.js';
	import { RideKind } from '../../../lib/gen/trackstand/v1/rides_pb.js';
	import { offline, storageLost, type Offline } from '../../../lib/offline/client.js';
	import { lostSentence } from '../../../lib/offline/storage-lost.js';
	import type { RideRow } from '../../../lib/ride/chunks.js';
	import { nav } from '../../../lib/nav.js';
	import { MOVING_ON } from '../../../lib/ride/cue-runner.js';
	import Dashboard from '../../../lib/ride/dashboard/Dashboard.svelte';
	import type { TileContext } from '../../../lib/ride/dashboard/tiles.js';
	import FinishedRide from '../../../lib/ride/FinishedRide.svelte';
	import { goOn } from '../../../lib/ride/go-on.js';
	import { ELSEWHERE } from '../../../lib/ride/lock.js';
	import { keptProfile, ProfileChanged, REPLACED, saveProfile, syncProfile, watchStaleProfile } from '../../../lib/ride/profile-sync.js';
	import { RideTaken, type LiveFigures, type Lost, type Missed, type Pause, type RecorderState } from '../../../lib/ride/recorder.js';
	import { sensors } from '../../../lib/ride/sensors/registry.js';
	import { rideShell, SIGN_IN_AFTER } from '../../../lib/ride/screen.js';
	import { rideSession, type RideSession } from '../../../lib/ride/session.js';
	import { liveLinks, type ShareRow } from '../../../lib/ride/shares.js';
	import ShareSheet from '../../../lib/ride/ShareSheet.svelte';
	import { formatDistance, formatDuration, type Units as UnitName } from '../../../lib/ride/units.js';
	import WheelQuestion from '../../../lib/ride/WheelQuestion.svelte';
	import { deviceZone } from '../../../lib/ride/when.js';

	// The ride screen (design § 3). Everything it shows comes from this phone: the profile kept by profile-sync.ts and
	// the recorder's store. On a phone an open ride has the whole window, and Pause and Finish never leave it.
	const shell = rideShell();
	const SESSION_WARN_MS = 4 * 3600_000;
	const DASH = '—';
	/** A tap this soon after the buttons changed was meant for the ones before. */
	const SETTLE_MS = 700;
	/** No cause: the shell's alert gives it (PATTERNS P15). */
	const FAILED = 'Couldn’t save.';
	const NOT_LOADED = 'Couldn’t load your settings.';
	const NOT_READ = 'Couldn’t read the rides on this phone.';

	let o = $state<Offline>();
	let session = $state<RideSession>();
	let profile = $state<Profile>();
	let recovered = $state<RideRow>();
	/** Another tab records or pauses a ride: this one offers nothing until that tab lets go. */
	let elsewhere = $state(false);
	let ready = $state(false);
	let chosen = $state<string>();
	let busy = $state(false);
	let failure = $state<string>();
	/** The ride finished on this page, shown until a new one is begun. */
	let finished = $state<string>();
	/** "Finish this ride?" is open. */
	let asking = $state(false);
	/** The sheet to share the ride from, and on a phone the Menu. */
	let sharing = $state(false);
	let menu = $state(false);
	/** The dashboard's page, kept when the phone is turned. */
	let dashboardPage = $state(0);
	let settling = $state(false);
	let startButton = $state<HTMLElement | null>(null);
	let wallClock = $state(Date.now());
	let replaced = $state(false);

	const noState = readable<RecorderState>('idle');
	const notMuted = readable(false);
	const noFigures = readable<LiveFigures | undefined>(undefined);
	const nothingMissed = readable<Missed | undefined>(undefined);
	const notLost = readable<Lost | undefined>(undefined);
	const notPaused = readable<Pause | undefined>(undefined);
	const notShared = readable<ShareRow[]>([]);
	const rec = $derived(session?.recorder.state ?? noState);
	const figures = $derived(session?.recorder.figures ?? noFigures);
	const paused = $derived(session?.recorder.paused ?? notPaused);
	const lost = $derived(session?.recorder.lost ?? notLost);
	const missed = $derived(session?.recorder.missed ?? nothingMissed);
	const muted = $derived(session?.cues.muted ?? notMuted);
	const shares = $derived(session?.shares ?? notShared);
	const links = $derived(liveLinks($shares, wallClock).length);
	const open = $derived($rec === 'recording' || $rec === 'paused');
	const units: UnitName = $derived(profile?.units === Units.IMPERIAL ? 'imperial' : 'metric');
	const hasWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
	const time = (ms: number) => clock(ms, deviceZone());
	const expiresAt = $derived(o?.identity.sessionExpiresAt ? Date.parse(o.identity.sessionExpiresAt) : undefined);
	const sessionShort = $derived(expiresAt !== undefined && expiresAt - wallClock < SESSION_WARN_MS);
	// Without a sensor a static ride records nothing but its time.
	const kind = $derived(chosen ?? ($sensors.length === 0 ? 'route' : 'static'));
	// Only a new ride needs the role: one that is on this phone can still be finished.
	const records = $derived(o?.identity.permissions.includes('ride:write') ?? false);
	/** A static ride is measured by the wheel; a route ride goes by GPS until the wheel size is confirmed. */
	const askWheel = $derived(profile !== undefined && !profile.wheelConfirmed && kind === 'static');
	const canStart = $derived(ready && !busy && !recovered && profile !== undefined && !askWheel);

	$effect(() => {
		let gone = false;
		let unwatch: (() => void) | undefined;
		offline().then(
			async (opened) => {
				// The layout says why there is no store.
				if (gone || 'reason' in opened) return;
				o = opened;
				const s = rideSession(opened);
				await goOn(opened);
				const show = () => {
					if (gone) return;
					profile = s.profile;
					session = s;
					ready = true;
				};
				// A ride that is open, here or left so, is shown from what this phone has; only a new one waits for the server's
				// settings.
				if (s.openRide() !== undefined) show();
				else {
					try {
						s.profile ??= (await keptProfile(opened.store))?.profile;
						await look(s);
						if (recovered || elsewhere) show();
					} catch {
						// The two reads below say what failed.
					}
				}
				try {
					const kept = await syncProfile(opened.store);
					if (kept) s.profile = kept.profile;
				} catch {
					failure = NOT_LOADED;
				}
				await look(s).catch(() => (failure = NOT_READ));
				if (gone) return;
				show();
				// Another device saved settings first: the server's are taken and said so.
				unwatch = watchStaleProfile(opened, (kept) => replace(s, kept.profile));
			},
			() => undefined
		);
		const tick = setInterval(() => {
			wallClock = Date.now();
			if (session && !busy) void look(session).catch(() => undefined);
		}, 1000);
		return () => {
			gone = true;
			unwatch?.();
			clearInterval(tick);
		};
	});

	/** A ride open on this page goes on; one an earlier page left is offered back, unless another tab holds it. */
	async function look(s: RideSession) {
		const closed = () => ['idle', 'finished'].includes(get(s.recorder.state));
		if (!closed()) return;
		const there = await s.lock.elsewhere();
		const row = await s.recorder.recoverable();
		if (!closed()) return;
		elsewhere = there;
		recovered = row;
		if (failure === NOT_READ) failure = undefined;
	}

	/** `taken`: what the screen says when another tab has the ride by then. */
	async function act(fn: (s: RideSession) => Promise<unknown>, taken?: string) {
		if (!session || busy) return;
		busy = true;
		failure = undefined;
		try {
			await fn(session);
		} catch (e) {
			if (e instanceof RideTaken) {
				failure = taken;
				await look(session).catch(() => undefined);
			} else failure = FAILED;
		} finally {
			busy = false;
		}
	}

	// "Ride started" is spoken here, inside the tap, before anything is awaited: that is what unlocks speech on a phone.
	const start = () => {
		session?.announceStart();
		return act(async (s) => {
			finished = undefined;
			await s.start(kind === 'route' ? RideKind.ROUTE : RideKind.STATIC);
		}, 'Ride not started.');
	};

	function replace(s: RideSession, by: Profile) {
		s.profile = profile = by;
		replaced = true;
	}

	/** The wheel size, kept on this phone and sent as every save of the settings is. */
	async function confirmWheel(wheelMm: number) {
		if (!o || !session || !profile) return;
		replaced = false;
		try {
			session.profile = profile = await saveProfile(o.store, profile, { wheelMm, wheelConfirmed: true });
		} catch (e) {
			// Another tab saved the wheel first.
			if (!(e instanceof ProfileChanged)) throw e;
			return replace(session, e.kept);
		}
		toast('Wheel saved');
		// Start moves to where the question was.
		settle();
		await tick();
		startButton?.focus();
	}

	const resume = () => act((s) => s.recorder.resume());

	const finish = () =>
		act(async (s) => {
			await s.recorder.finish();
			if (get(s.recorder.state) === 'finished') finished = s.rideId;
		});

	const resumeRecovered = () =>
		act(async (s) => {
			if (!recovered) return;
			await s.resumeFrom(recovered);
			recovered = undefined;
		}, 'Ride not resumed.');

	const finishRecovered = () =>
		act(async (s) => {
			if (!recovered) return;
			const { id } = recovered;
			await s.recorder.finishNow(id);
			recovered = undefined;
			if (get(s.recorder.state) === 'finished') finished = id;
		});

	let settled: ReturnType<typeof setTimeout> | undefined;
	function settle() {
		settling = true;
		clearTimeout(settled);
		settled = setTimeout(() => (settling = false), SETTLE_MS);
	}

	// The buttons change places, or what they do, with the ride's state and with the question about finishing it.
	let shown = '';
	$effect(() => {
		const now = `${$rec} ${asking}`;
		const first = shown === '';
		if (now === shown) return;
		shown = now;
		if (first) return;
		settle();
	});

	$effect(() => {
		if (!open) asking = sharing = false;
		if (!shell.bare) menu = false;
	});

	const soFar = $derived.by(() => {
		if (!$figures) return '';
		const { summary, elapsedMs } = $figures;
		const time = formatDuration(elapsedMs / 1000);
		return summary.hasDistance ? `Distance ${formatDistance(summary.distanceM, units)}, ride time ${time}.` : `Ride time ${time}.`;
	});

	const sensorWords = { connected: 'Connected', connecting: 'Connecting', lost: 'Lost' } as const;
	let sensorStates = $state<Record<string, keyof typeof sensorWords>>({});
	$effect(() => {
		const stops = $sensors.map((sensor) => sensor.state.subscribe((st) => (sensorStates[sensor.id] = st)));
		return () => stops.forEach((stop) => stop());
	});
	const noSensor = $derived(!$sensors.some((sensor) => sensorStates[sensor.id] === 'connected'));

	const heading = $derived($rec === 'recording' ? 'Recording' : $rec === 'paused' ? 'Paused' : 'Ride');
	/** The other pages a rider may want on the way: the shell, with the tab that leads back, is there again. */
	const others = $derived(
		// On this phone is there for the open ride itself, also when its rider is none any more.
		nav.filter(
			(e) => e.href !== '/ride' && (e.href === '/rides' || e.permission === undefined || o?.identity.permissions.includes(e.permission))
		)
	);

	function share() {
		menu = false;
		sharing = true;
	}

	const layout = $derived(session?.kind === RideKind.ROUTE ? profile?.routeLayout : profile?.staticLayout);
	const tileContext = $derived.by((): TileContext | undefined => {
		const f = $figures;
		if (!f || !session) return undefined;
		return {
			figures: f,
			units,
			rideKind: session.kind,
			zoneFloors: profile?.zoneFloors ?? [],
			nowMs: wallClock,
			sensors: $sensors.map((sensor) => ({ name: sensor.name, state: sensorStates[sensor.id] ?? 'connecting' })),
			paused: $rec === 'paused'
		};
	});

	// The GPS indicator follows the newest fix, not the watch's state alone: a fix older than 3 s is no signal.
	const gpsWords = $derived.by(() => {
		if (!session) return '';
		void wallClock;
		if (session.gps.latest(performance.timeOrigin + performance.now())) return 'Signal';
		const st = session.gps.state;
		return st === 'denied' ? 'Location not allowed' : st === 'unavailable' ? 'No location' : 'Waiting for a fix';
	});
</script>

{#snippet begin()}
	{#if !profile && failure === NOT_LOADED}
		<!-- The alert above says it. -->
	{:else if !profile}
		<Alert.Root>
			<Alert.Description>Connect once to load your settings.</Alert.Description>
		</Alert.Root>
	{/if}
	{#if sessionShort}
		<Alert.Root>
			<Alert.Description>
				Your session ends in less than 4 hours, before a long ride would be sent.
				<a href="/login?next=%2Fride" class="font-semibold underline">Sign in first</a>
			</Alert.Description>
		</Alert.Root>
	{/if}
	{#if !hasWorker}
		<Alert.Root>
			<Alert.Description>Open this screen before you lose signal.</Alert.Description>
		</Alert.Root>
	{/if}
	<RadioGroup.Root name="kind" legend="Kind of ride" bind:value={() => kind, (v) => (chosen = v)}>
		<RadioGroup.Item
			value="static"
			description={noSensor
				? 'On a trainer. No sensor connected: this ride records its time only.'
				: 'On a trainer: speed and distance from the wheel sensor'}
		>
			Static
		</RadioGroup.Item>
		<RadioGroup.Item value="route" description="Outdoors: GPS position and a drawn track">Route</RadioGroup.Item>
	</RadioGroup.Root>
	{#if profile && askWheel}
		<WheelQuestion wheelMm={profile.wheelMm} save={confirmWheel} />
	{/if}
	<Button bind:ref={startButton} disabled={!canStart} onclick={start}>Start</Button>
	{#if profile}
		<a href="/dashboard/edit?kind={kind}" class="flex min-h-11 items-center font-semibold underline">Edit dashboard</a>
	{/if}
{/snippet}

{#snippet alerts()}
	{#if shell.bare && $storageLost}
		<!-- The shell's own alert lies under the ride. -->
		<Alert.Root variant="destructive">
			<Alert.Description>{lostSentence($storageLost)}</Alert.Description>
			<Button variant="outline" onclick={() => location.reload()}>Reload</Button>
		</Alert.Root>
	{/if}
	{#if replaced}
		<Alert.Root>
			<Alert.Description>{REPLACED}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if failure}
		<Alert.Root variant="destructive">
			<Alert.Description>{failure}</Alert.Description>
		</Alert.Root>
	{/if}
{/snippet}

{#snippet pauses()}
	{#if $paused}
		<Alert.Root class="flex min-h-12 flex-wrap items-center justify-between gap-2 font-semibold">
			{#if $paused.auto}
				<p>Paused. Goes on when you move.</p>
			{:else if $paused.moving}
				<p>{MOVING_ON}</p>
				<Button disabled={busy} onclick={resume}>Resume</Button>
			{:else}
				<p>Paused since {time($paused.since)}. Nothing is recorded.</p>
			{/if}
		</Alert.Root>
	{/if}
	{#if $missed && $missed.from < $missed.to && time($missed.from) !== time($missed.to)}
		<p class="text-(length:--font-size-secondary)">
			Not recorded from {time($missed.from)} to {time($missed.to)}. The time counts, the distance does not.
		</p>
	{/if}
{/snippet}

{#snippet controls(size: ButtonSize)}
	{#if $rec === 'recording'}
		<Button {size} disabled={busy} onclick={() => act((s) => s.recorder.pause())}>Pause</Button>
	{:else}
		<Button {size} disabled={busy} onclick={resume}>Resume</Button>
	{/if}
	<Button {size} variant="outline" data-finish disabled={busy} onclick={() => (asking = true)}>Finish</Button>
{/snippet}

{#snippet extras()}
	<div class="flex flex-wrap items-center gap-2">
		<Toggle pressed={$muted} onPressedChange={(on) => session?.cues.setMuted(on)}>Mute cues</Toggle>
		{#if open}
			<Button variant="outline" onclick={share}>Share this ride</Button>
			{#if links > 0}<p>{links} live {links === 1 ? 'link' : 'links'}</p>{/if}
		{/if}
	</div>
	<section aria-labelledby="sensors" class="grid gap-2">
		<h2 id="sensors" class="text-(length:--font-size-section) font-(--heading-weight)">Sensors</h2>
		{#if open && session?.kind === RideKind.ROUTE}
			<p><span class="text-muted-foreground">GPS:</span> {gpsWords}</p>
		{/if}
		{#if $sensors.length === 0}
			<p><span aria-hidden="true">{DASH}</span> No sensors yet</p>
		{:else}
			<ul class="grid gap-1">
				{#each $sensors as sensor (sensor.id)}
					<li>{sensor.name}: {sensorWords[sensorStates[sensor.id] ?? 'connecting']}</li>
				{/each}
			</ul>
			{#if open && session?.gpsOnly}
				<p>Speed and distance come from GPS on this ride: your wheel size was not confirmed when it started.</p>
			{:else if !open && kind === 'route' && profile && !profile.wheelConfirmed}
				<p>
					Speed and distance come from GPS. To count them from a wheel sensor,
					<a href="/settings#wheel" class="font-semibold underline">confirm your wheel size</a> first.
				</p>
			{/if}
		{/if}
	</section>
{/snippet}

<svelte:head>
	<title>Ride · {appName}</title>
</svelte:head>

{#if shell.bare && open}
	<!-- Only the middle scrolls: Pause and Finish stand where they are, whatever stands above them. Gaps in px: they do not
		grow with the text, which needs the room. -->
	<div
		class="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-[8px] bg-background pt-[max(8px,env(safe-area-inset-top))] pr-[max(16px,env(safe-area-inset-right))] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] landscape:grid-cols-[minmax(0,1fr)_9rem] landscape:grid-rows-[auto_minmax(0,1fr)] landscape:gap-x-[16px] {settling
			? 'pointer-events-none'
			: ''}"
	>
		<div
			class="flex min-h-12 flex-wrap items-center gap-x-3 text-(length:--font-size-section) max-[359px]:gap-x-2 max-[359px]:text-(length:--font-size-body) landscape:col-span-2"
		>
			<h1 class="font-(--heading-weight)">{heading}</h1>
			<p class="tabular-nums">
				<span class="sr-only">Ride time </span>{formatDuration(($figures?.elapsedMs ?? 0) / 1000)}
			</p>
			<div class="ml-auto flex items-center gap-2">
				{#if shell.sync}
					<!-- The kit's status without its words, which a screen reader still reads. -->
					<span
						class="contents [&_:is(a,button)]:size-(--control-height) [&_:is(a,button)]:shrink-0 [&_:is(a,button)]:gap-0 [&_:is(a,button)]:px-0 [&_:is(a,button)]:text-[0px] [&_svg]:size-5"
					>
						<SyncStatus status={shell.sync.status} href={shell.sync.href} onopen={shell.sync.open} deferSignIn={SIGN_IN_AFTER} />
					</span>
				{/if}
				<Button variant="outline" aria-haspopup="dialog" onclick={() => (menu = true)}>Menu</Button>
			</div>
		</div>
		<div class="flex min-h-0 flex-col gap-[8px] overflow-y-auto *:shrink-0">
			{@render alerts()}
			{@render pauses()}
			{#if layout && tileContext}
				<Dashboard {layout} context={tileContext} bind:index={dashboardPage} fill />
			{/if}
		</div>
		<div
			class="grid grid-cols-2 gap-[16px] *:px-[8px] landscape:-m-[4px] landscape:flex landscape:min-h-0 landscape:flex-col landscape:overflow-y-auto landscape:p-[4px] landscape:*:shrink-0 landscape:*:first:mt-auto"
		>
			{@render controls('lg')}
		</div>
	</div>

	<Sheet.Root bind:open={menu}>
		<Sheet.Content>
			<Sheet.Header><Sheet.Title>Menu</Sheet.Title></Sheet.Header>
			{@render extras()}
			<nav aria-labelledby="goes-on" class="grid gap-1">
				<h2 id="goes-on" class="text-(length:--font-size-section) font-(--heading-weight)">The ride goes on</h2>
				{#each others as { href, label, icon: Icon } (href)}
					<a {href} class="flex min-h-(--control-height) items-center gap-3 rounded-(--radius-control) font-semibold hover:bg-accent">
						<Icon aria-hidden="true" class="size-5" />{label}
					</a>
				{/each}
			</nav>
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<Page.Root class={settling ? 'pointer-events-none' : ''}>
		<PageHeader title={heading} />
		{#if !ready}
			<Spinner />
		{:else}
			{@render alerts()}
			{#if open}
				{@render pauses()}
				{#if layout && tileContext}
					<Dashboard {layout} context={tileContext} bind:index={dashboardPage} />
				{/if}
			{/if}
			<Page.Main>
				{#if $rec === 'store_lost'}
					<Alert.Root variant="destructive">
						<Alert.Title>Recording stopped{$lost ? ` at ${time($lost.at)}` : ''}.</Alert.Title>
						<Alert.Description>
							What was recorded is kept on this phone.
							{#if $lost?.full}Free some space, then reload to go on with this ride.{/if}
						</Alert.Description>
						<Button variant="outline" class="mt-2 justify-self-start" onclick={() => location.reload()}>Reload</Button>
					</Alert.Root>
				{:else if open}
					<div class="grid grid-cols-2 gap-4">{@render controls('default')}</div>
				{:else if elsewhere}
					<Alert.Root>
						<Alert.Description>{ELSEWHERE}</Alert.Description>
					</Alert.Root>
				{:else if recovered}
					<Card.Root>
						<Card.Header>
							<Card.Title level={2}>A ride on this phone was not finished</Card.Title>
							<Card.Description>
								Started: {when(recovered.startedAt, Date.now(), deviceZone())}. Resume it, or finish it at its
								last second.
							</Card.Description>
						</Card.Header>
						<Card.Footer>
							<FormActions class="w-full">
								<Button disabled={busy} onclick={resumeRecovered}>Resume</Button>
								<Button variant="outline" disabled={busy} onclick={finishRecovered}>Finish it now</Button>
							</FormActions>
						</Card.Footer>
					</Card.Root>
				{:else if finished && o}
					<FinishedRide {o} id={finished} {units} />
					<Button onclick={() => (finished = undefined)}>Start a new ride</Button>
				{:else if !records}
					<EmptyState title="Recording is for riders">
						{#if o?.identity.permissions.includes('tenantkit_users:read')}
							<Button href="/admin/users">Users</Button>
						{/if}
					</EmptyState>
				{:else}
					{@render begin()}
				{/if}
			</Page.Main>
			{#if records || open}
				<Page.Aside>{@render extras()}</Page.Aside>
			{/if}
		{/if}
	</Page.Root>
{/if}

{#if session && o && open}
	<ShareSheet bind:open={sharing} {session} {o} recording={$rec === 'recording'} nowMs={wallClock} />
{/if}

<AlertDialog.Root bind:open={asking}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Finish this ride?</AlertDialog.Title>
			<AlertDialog.Description class="tabular-nums">{soFar}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class={settling ? 'pointer-events-none' : ''}>
			<Button data-finish disabled={busy} onclick={finish}>Finish</Button>
			<AlertDialog.Cancel>Keep riding</AlertDialog.Cancel>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
