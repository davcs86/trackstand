<script lang="ts">
	import { Alert, AlertDialog, Button, Card, PageHeader, RadioGroup, Spinner, Toggle } from '@hom3lab/tenant-kit-ui';
	import { get, readable } from 'svelte/store';
	import { appName } from '../../../lib/app.js';
	import { Units, type Profile } from '../../../lib/gen/trackstand/v1/profile_pb.js';
	import { RideKind } from '../../../lib/gen/trackstand/v1/rides_pb.js';
	import { offline, type Offline } from '../../../lib/offline/client.js';
	import type { RideRow } from '../../../lib/ride/chunks.js';
	import { MOVING_ON } from '../../../lib/ride/cue-runner.js';
	import Dashboard from '../../../lib/ride/dashboard/Dashboard.svelte';
	import type { TileContext } from '../../../lib/ride/dashboard/tiles.js';
	import FinishedRide from '../../../lib/ride/FinishedRide.svelte';
	import { ELSEWHERE } from '../../../lib/ride/lock.js';
	import { REPLACED, syncProfile, watchStaleProfile } from '../../../lib/ride/profile-sync.js';
	import { RideTaken, type LiveFigures, type Lost, type Missed, type Pause, type RecorderState } from '../../../lib/ride/recorder.js';
	import { sensors } from '../../../lib/ride/sensors/registry.js';
	import { rideSession, type RideSession } from '../../../lib/ride/session.js';
	import ShareSheet from '../../../lib/ride/ShareSheet.svelte';
	import { formatDistance, formatDuration, type Units as UnitName } from '../../../lib/ride/units.js';
	import { clockTime, when } from '../../../lib/ride/when.js';

	// The ride screen (design § 3): Start, the rider's dashboard (§ 8), Pause and Finish, and the recovery of a ride left open.
	// Everything it shows comes from this phone: the profile kept by profile-sync.ts and the recorder's store.
	const SESSION_WARN_MS = 4 * 3600_000;
	const DASH = '—';
	/** A tap this soon after the buttons changed was meant for the ones before. */
	const SETTLE_MS = 700;
	const STORAGE = "Couldn't save. This device's storage is not available to this app.";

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
	let settling = $state(false);
	let wallClock = $state(Date.now());
	let replaced = $state(false);

	const noState = readable<RecorderState>('idle');
	const notMuted = readable(false);
	const noFigures = readable<LiveFigures | undefined>(undefined);
	const nothingMissed = readable<Missed | undefined>(undefined);
	const notLost = readable<Lost | undefined>(undefined);
	const notPaused = readable<Pause | undefined>(undefined);
	const rec = $derived(session?.recorder.state ?? noState);
	const figures = $derived(session?.recorder.figures ?? noFigures);
	const paused = $derived(session?.recorder.paused ?? notPaused);
	const lost = $derived(session?.recorder.lost ?? notLost);
	const missed = $derived(session?.recorder.missed ?? nothingMissed);
	const muted = $derived(session?.cues.muted ?? notMuted);
	const open = $derived($rec === 'recording' || $rec === 'paused');
	const units: UnitName = $derived(profile?.units === Units.IMPERIAL ? 'imperial' : 'metric');
	const hasWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
	const expiresAt = $derived(o?.identity.sessionExpiresAt ? Date.parse(o.identity.sessionExpiresAt) : undefined);
	const sessionShort = $derived(expiresAt !== undefined && expiresAt - wallClock < SESSION_WARN_MS);
	// Without a sensor a static ride records nothing but its time.
	const kind = $derived(chosen ?? ($sensors.length === 0 ? 'route' : 'static'));
	const canStart = $derived(ready && !busy && !recovered && profile !== undefined && profile.wheelConfirmed);

	$effect(() => {
		let gone = false;
		let unwatch: (() => void) | undefined;
		offline().then(
			async (opened) => {
				// The layout says why there is no store.
				if (gone || 'reason' in opened) return;
				o = opened;
				const s = rideSession(opened);
				try {
					const kept = await syncProfile(opened.store);
					if (kept) s.profile = kept.profile;
					await look(s);
				} catch {
					failure = STORAGE;
				}
				if (gone) return;
				profile = s.profile;
				session = s;
				ready = true;
				// Another device saved settings first: the server's are taken and said so.
				unwatch = watchStaleProfile(opened, (kept) => {
					s.profile = kept.profile;
					profile = kept.profile;
					replaced = true;
				});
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
			} else failure = STORAGE;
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

	// The buttons change places, or what they do, with the ride's state and with the question about finishing it.
	let shown = '';
	$effect(() => {
		const now = `${$rec} ${asking}`;
		const first = shown === '';
		if (now === shown) return;
		shown = now;
		if (first) return;
		settling = true;
		const id = setTimeout(() => (settling = false), SETTLE_MS);
		return () => clearTimeout(id);
	});

	$effect(() => {
		if (!open) asking = false;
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

{#snippet mute()}
	<Toggle pressed={$muted} onPressedChange={(on) => session?.cues.setMuted(on)}>
		{#if $muted}<span aria-hidden="true">✓</span>{/if}
		Mute cues
	</Toggle>
{/snippet}

<svelte:head>
	<title>Ride · {appName}</title>
</svelte:head>

<PageHeader
	title={$rec === 'recording' ? 'Recording' : $rec === 'paused' ? 'Paused' : 'Ride'}
	description={o && !open ? `Signed in as ${o.identity.username}` : undefined}
/>

<div class="grid gap-4 {settling ? 'pointer-events-none' : ''}">
	{#if !ready}
		<Spinner />
	{:else}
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

		{#if $rec === 'store_lost'}
			<Alert.Root variant="destructive">
				<Alert.Title>Recording stopped{$lost ? ` at ${clockTime($lost.at)}` : ''}.</Alert.Title>
				<Alert.Description>
					What was recorded is kept on this phone.
					{#if $lost?.full}Free some space, then reload to go on with this ride.{/if}
				</Alert.Description>
				<Button variant="outline" class="mt-2 justify-self-start" onclick={() => location.reload()}>Reload</Button>
			</Alert.Root>
		{:else if open}
			{#if $paused}
				<Alert.Root class="flex min-h-12 flex-wrap items-center justify-between gap-2 font-semibold">
					{#if $paused.auto}
						<p>Paused. Goes on when you move.</p>
					{:else if $paused.moving}
						<p>{MOVING_ON}</p>
						<Button disabled={busy} onclick={resume}>Resume</Button>
					{:else}
						<p>Paused since {clockTime($paused.since)}. Nothing is recorded.</p>
					{/if}
				</Alert.Root>
			{/if}
			{#if $missed && clockTime($missed.from) !== clockTime($missed.to)}
				<p class="text-(length:--font-size-secondary)">
					Not recorded from {clockTime($missed.from)} to {clockTime($missed.to)}. The time counts, the distance does not.
				</p>
			{/if}
			{#if layout && tileContext}
				<Dashboard {layout} context={tileContext} />
			{/if}
			{#if session?.kind === RideKind.ROUTE}
				<p class="text-(length:--font-size-secondary)"><span class="text-muted-foreground">GPS:</span> {gpsWords}</p>
			{/if}
			<div class="grid grid-cols-2 gap-4">
				{#if $rec === 'recording'}
					<Button disabled={busy} onclick={() => act((s) => s.recorder.pause())}>Pause</Button>
				{:else}
					<Button disabled={busy} onclick={resume}>Resume</Button>
				{/if}
				<Button variant="outline" disabled={busy} onclick={() => (asking = true)}>Finish</Button>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{@render mute()}
				{#if session && o}
					<ShareSheet {session} {o} recording={$rec === 'recording'} nowMs={wallClock} />
				{/if}
			</div>
		{:else if elsewhere}
			<Alert.Root>
				<Alert.Description>{ELSEWHERE}</Alert.Description>
			</Alert.Root>
		{:else if recovered}
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>A ride on this phone was not finished</Card.Title>
					<Card.Description>
						Started {when(recovered.startedAt)}. Resume it, or finish it at its last
						second.
					</Card.Description>
				</Card.Header>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button disabled={busy} onclick={resumeRecovered}>Resume</Button>
					<Button variant="outline" disabled={busy} onclick={finishRecovered}>Finish it now</Button>
				</Card.Footer>
			</Card.Root>
		{:else if finished && o}
			<FinishedRide {o} id={finished} {units} />
			<Button onclick={() => (finished = undefined)}>Start a new ride</Button>
		{:else}
			{#if !profile}
				<Alert.Root>
					<Alert.Description>Connect once to load your settings.</Alert.Description>
				</Alert.Root>
			{:else if !profile.wheelConfirmed}
				<Alert.Root>
					<Alert.Description>
						<a href="/settings" class="font-semibold underline">Set your wheel size first</a>
					</Alert.Description>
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
			<Button disabled={!canStart} onclick={start}>Start</Button>
			{#if profile}
				<a href="/dashboard/edit?kind={kind}" class="flex min-h-11 items-center font-semibold underline">Edit dashboard</a>
			{/if}
		{/if}

		{#if !open}<div>{@render mute()}</div>{/if}

		<section aria-labelledby="sensors" class="grid gap-2">
			<h2 id="sensors" class="text-(length:--font-size-section) font-(--heading-weight)">Sensors</h2>
			{#if $sensors.length === 0}
				<p><span aria-hidden="true">{DASH}</span> No sensors yet</p>
			{:else}
				<ul class="grid gap-1">
					{#each $sensors as sensor (sensor.id)}
						<li>{sensor.name}: {sensorWords[sensorStates[sensor.id] ?? 'connecting']}</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>

<AlertDialog.Root bind:open={asking}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Finish this ride?</AlertDialog.Title>
			<AlertDialog.Description class="tabular-nums">{soFar}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class={settling ? 'pointer-events-none' : ''}>
			<AlertDialog.Cancel>Keep riding</AlertDialog.Cancel>
			<Button disabled={busy} onclick={finish}>Finish</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
