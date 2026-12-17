<script lang="ts">
	import { Alert, Button, Card, PageHeader, RadioGroup, Spinner, Toggle } from '@hom3lab/tenant-kit-ui';
	import { get, readable } from 'svelte/store';
	import { appName } from '../../../lib/app.js';
	import { Units, type Profile } from '../../../lib/gen/trackstand/v1/profile_pb.js';
	import { RideKind } from '../../../lib/gen/trackstand/v1/rides_pb.js';
	import { offline, type Offline } from '../../../lib/offline/client.js';
	import type { RideRow } from '../../../lib/ride/chunks.js';
	import { syncProfile } from '../../../lib/ride/profile-sync.js';
	import type { LiveFigures, RecorderState } from '../../../lib/ride/recorder.js';
	import { sensors } from '../../../lib/ride/sensors/registry.js';
	import { rideSession, type RideSession } from '../../../lib/ride/session.js';
	import { formatDistance, formatDuration, formatSpeed, type Units as UnitName } from '../../../lib/ride/units.js';

	// The ride screen (design § 3): Start, the live figures, Pause and Finish, and the recovery of a ride left open.
	// Everything it shows comes from this phone: the profile kept by profile-sync.ts and the recorder's store.
	const SESSION_WARN_MS = 4 * 3600_000;
	const DASH = '—';
	const STORAGE = "Couldn't save. This device's storage is not available to this app.";

	let o = $state<Offline>();
	let session = $state<RideSession>();
	let profile = $state<Profile>();
	let recovered = $state<RideRow>();
	let ready = $state(false);
	let kind = $state('static');
	let busy = $state(false);
	let failure = $state<string>();
	let finishedNow = $state(false);
	let wallClock = $state(Date.now());

	const noState = readable<RecorderState>('idle');
	const notMuted = readable(false);
	const noFigures = readable<LiveFigures | undefined>(undefined);
	const rec = $derived(session?.recorder.state ?? noState);
	const figures = $derived(session?.recorder.figures ?? noFigures);
	const muted = $derived(session?.cues.muted ?? notMuted);
	const open = $derived($rec === 'recording' || $rec === 'paused');
	const units: UnitName = $derived(profile?.units === Units.IMPERIAL ? 'imperial' : 'metric');
	const hasWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
	const expiresAt = $derived(o?.identity.sessionExpiresAt ? Date.parse(o.identity.sessionExpiresAt) : undefined);
	const sessionShort = $derived(expiresAt !== undefined && expiresAt - wallClock < SESSION_WARN_MS);
	const canStart = $derived(ready && !busy && !recovered && profile !== undefined && profile.wheelConfirmed);

	$effect(() => {
		let gone = false;
		offline().then(
			async (opened) => {
				// The layout says why there is no store.
				if (gone || 'reason' in opened) return;
				o = opened;
				const s = rideSession(opened.store);
				try {
					const kept = await syncProfile(opened.store);
					if (kept) s.profile = kept.profile;
					// A ride already open on this page goes on; one left open by an earlier page is offered back.
					if (!gone && get(s.recorder.state) === 'idle') recovered = await s.recorder.recoverable();
				} catch {
					failure = STORAGE;
				}
				if (gone) return;
				profile = s.profile;
				session = s;
				ready = true;
			},
			() => undefined
		);
		const tick = setInterval(() => (wallClock = Date.now()), 1000);
		return () => {
			gone = true;
			clearInterval(tick);
		};
	});

	async function act(fn: (s: RideSession) => Promise<unknown>) {
		if (!session || busy) return;
		busy = true;
		failure = undefined;
		try {
			await fn(session);
		} catch {
			failure = STORAGE;
		} finally {
			busy = false;
		}
	}

	// "Ride started" is spoken here, inside the tap, before anything is awaited: that is what unlocks speech on a phone.
	const start = () => {
		session?.announceStart();
		return act(async (s) => {
			finishedNow = false;
			await s.start(kind === 'route' ? RideKind.ROUTE : RideKind.STATIC);
		});
	};

	const finish = () =>
		act(async (s) => {
			await s.recorder.finish();
			finishedNow = get(s.recorder.state) === 'finished';
		});

	const resumeRecovered = () =>
		act(async (s) => {
			if (!recovered) return;
			await s.resumeFrom(recovered);
			recovered = undefined;
		});

	const finishRecovered = () =>
		act(async (s) => {
			if (!recovered) return;
			await s.recorder.finishNow(recovered.id);
			recovered = undefined;
			finishedNow = get(s.recorder.state) === 'finished';
		});

	const shown = $derived.by(() => {
		const f = $figures;
		const sample = f?.sample;
		const known = (v: number | undefined, unit: string) => (v === undefined ? DASH : `${v} ${unit}`);
		return [
			{ label: 'Ride time', value: f ? formatDuration(f.elapsedMs / 1000) : DASH },
			{ label: 'Distance', value: f?.summary.hasDistance ? formatDistance(f.summary.distanceM, units) : DASH },
			{ label: 'Speed', value: sample?.speed === undefined ? DASH : formatSpeed(sample.speed, units) },
			{ label: 'Cadence', value: known(sample?.cadence, 'rpm') },
			{ label: 'Heart rate', value: known(sample?.hr, 'bpm') },
			{ label: 'Power', value: known(sample?.power, 'W') }
		];
	});

	// The GPS indicator follows the newest fix, not the watch's state alone: a fix older than 3 s is no signal.
	const gpsWords = $derived.by(() => {
		if (!session) return '';
		void wallClock;
		if (session.gps.latest(performance.timeOrigin + performance.now())) return 'Signal';
		const st = session.gps.state;
		return st === 'denied' ? 'Location not allowed' : st === 'unavailable' ? 'No location' : 'Waiting for a fix';
	});

	const sensorWords = { connected: 'Connected', connecting: 'Connecting', lost: 'Lost' } as const;
	let sensorStates = $state<Record<string, keyof typeof sensorWords>>({});
	$effect(() => {
		const stops = $sensors.map((sensor) => sensor.state.subscribe((st) => (sensorStates[sensor.id] = st)));
		return () => stops.forEach((stop) => stop());
	});
</script>

<svelte:head>
	<title>Ride · {appName}</title>
</svelte:head>

<PageHeader
	title={$rec === 'recording' ? 'Recording' : $rec === 'paused' ? 'Paused' : 'Ride'}
	description={o ? `Recording as ${o.identity.username}` : undefined}
/>

<div class="grid gap-4">
	{#if !ready}
		<Spinner />
	{:else}
		{#if failure}
			<Alert.Root variant="destructive">
				<Alert.Description>{failure}</Alert.Description>
			</Alert.Root>
		{/if}

		{#if $rec === 'store_lost'}
			<Alert.Root variant="destructive">
				<Alert.Title>Recording stopped.</Alert.Title>
				<Alert.Description>What was recorded is kept on this phone.</Alert.Description>
			</Alert.Root>
		{:else if open}
			<Card.Root>
				<Card.Content>
					<dl class="grid grid-cols-2 gap-3 md:grid-cols-3">
						{#each shown as figure (figure.label)}
							<div class="grid gap-1">
								<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{figure.label}</dt>
								<dd class="text-(length:--font-size-title) font-(--heading-weight) tabular-nums">
									{figure.value}
								</dd>
							</div>
						{/each}
					</dl>
				</Card.Content>
			</Card.Root>
			{#if session?.kind === RideKind.ROUTE}
				<p class="text-(length:--font-size-secondary)"><span class="text-muted-foreground">GPS:</span> {gpsWords}</p>
			{/if}
			<div class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
				{#if $rec === 'recording'}
					<Button variant="outline" disabled={busy} onclick={() => act((s) => s.recorder.pause())}>Pause</Button>
				{:else}
					<Button variant="outline" disabled={busy} onclick={() => act((s) => s.recorder.resume())}>Resume</Button>
				{/if}
				<Button disabled={busy} onclick={finish}>Finish</Button>
			</div>
		{:else if recovered}
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>A ride on this phone was not finished</Card.Title>
					<Card.Description>
						Started {new Date(recovered.startedAt).toLocaleString()}. Resume it, or finish it at its last
						second.
					</Card.Description>
				</Card.Header>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button disabled={busy} onclick={resumeRecovered}>Resume</Button>
					<Button variant="outline" disabled={busy} onclick={finishRecovered}>Finish it now</Button>
				</Card.Footer>
			</Card.Root>
		{:else}
			{#if finishedNow}
				<Alert.Root>
					<Alert.Description>
						Saved on this phone. It will be sent when you're back online.
						<a href="/rides" class="font-semibold underline">On this phone</a>
					</Alert.Description>
				</Alert.Root>
			{/if}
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
			<RadioGroup.Root name="kind" legend="Kind of ride" bind:value={kind}>
				<RadioGroup.Item value="static" description="On a trainer: speed and distance from the wheel sensor">
					Static
				</RadioGroup.Item>
				<RadioGroup.Item value="route" description="Outdoors: GPS position and a drawn track">Route</RadioGroup.Item>
			</RadioGroup.Root>
			<Button disabled={!canStart} onclick={start}>Start</Button>
		{/if}

		<div>
			<Toggle pressed={$muted} onPressedChange={(on) => session?.cues.setMuted(on)}>
				{#if $muted}<span aria-hidden="true">✓</span>{/if}
				Mute cues
			</Toggle>
		</div>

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
