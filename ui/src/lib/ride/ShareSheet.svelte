<script lang="ts">
	import { Alert, Button, Card, clock, FormActions, RadioGroup, Sheet } from '@hom3lab/tenant-kit-ui';
	import { tick, untrack } from 'svelte';
	import type { Offline } from '../offline/client.js';
	import { RideKind } from '../gen/trackstand/v1/rides_pb.js';
	import type { RideRow } from './chunks.js';
	import type { RideSession } from './session.js';
	import { learnShares, liveLinks, MAX_LIVE_LINKS, mintShare, revokeShare, type MintFailure, type ShareRow } from './shares.js';
	import { deviceZone } from './when.js';

	// Sharing a ride in progress (design § 9). The token lives only in this component's state, until Done or another
	// ride, so a closed sheet does not lose the link; it is never stored, logged or put in an attribute.
	let {
		open = $bindable(false),
		session,
		o,
		recording,
		nowMs
	}: { open?: boolean; session: RideSession; o: Offline; recording: boolean; nowMs: number } = $props();

	const shares = $derived(session.shares);
	const live = $derived(liveLinks($shares, nowMs));
	const revoking = $derived($shares.filter((r) => r.revoked && r.expiresAt > nowMs));
	const route = $derived(session.kind === RideKind.ROUTE);

	let sendButton = $state<HTMLElement | null>(null);
	let online = $state(typeof navigator === 'undefined' || navigator.onLine !== false);
	let shows = $state('figures');
	let busy = $state(false);
	let failure = $state<string>();
	let link = $state<string>();
	let copied = $state(false);
	const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

	$effect(() => {
		const update = () => (online = navigator.onLine !== false);
		addEventListener('online', update);
		addEventListener('offline', update);
		// A revoke the server applied removes its row: read the links again whenever the outbox moves.
		const stop = o.outbox.status.subscribe(() => {
			void session.reloadShares().catch(() => undefined);
			if (unread) untrack(readLinks);
		});
		return () => {
			removeEventListener('online', update);
			removeEventListener('offline', update);
			stop();
		};
	});

	/** The server has not said which links the ride has: one whose answer was lost is on no list of this phone. */
	let unread = true;
	let reading: Promise<void> | undefined;
	/** Asked again while it has no answer: as the sheet opens or closes, once the phone is online, and as the outbox moves. */
	function readLinks(): Promise<void> | undefined {
		const id = session.openRide();
		if (!online || id === undefined) return;
		return (reading ??= learnShares(session.store, id)
			.then(() => ((unread = false), session.reloadShares()))
			.catch(() => void (unread = true))
			.finally(() => (reading = undefined)));
	}
	$effect(() => {
		void open;
		if (online) void untrack(readLinks);
	});

	const withLocation = $derived(route && shows === 'location');
	const what = (row: ShareRow) => (row.withLocation ? 'With location' : 'Figures only');
	const words = (row: ShareRow) =>
		row.madeAt === undefined
			? `${what(row)}, ends ${clock(row.expiresAt, deviceZone())}`
			: `Made ${clock(row.madeAt, deviceZone())}, ${what(row).toLowerCase()}`;

	function sentenceFor(refusal: MintFailure): string {
		if (refusal === 'finished') return 'A link can’t be made for this ride: it has finished.';
		if (refusal === 'failed') return 'Couldn’t make a link. Try again.';
		if (refusal === 'no_answer') return 'No answer. A link may have been made. If it is in the list, revoke it and make a new one.';
		if (revoking.length > 0) return 'A link is still being revoked. Try again when it is gone from the list.';
		return `This ride has ${MAX_LIVE_LINKS} live links, and this phone lists ${live.length} of them.${live.length > 0 ? ' Revoke one of these to make a new one.' : ''}`;
	}

	async function mint() {
		const id = session.openRide();
		if (!id || busy) return;
		busy = true;
		failure = undefined;
		link = undefined;
		copied = false;
		try {
			const ride = await session.store.read<RideRow>('rides', id);
			const got = ride ? await mintShare(session.store, ride, withLocation) : 'failed';
			await session.reloadShares();
			if (typeof got !== 'string') {
				link = `${location.origin}/share?t=${got.token}`;
				await tick();
				sendButton?.focus();
				return;
			}
			if (got !== 'too_many') failure = sentenceFor(got);
			// The list that an earlier question brings may be older than this answer.
			await reading;
			unread = true;
			await readLinks();
			// With all of them on the list, the sheet itself says that one must go.
			if (got === 'too_many' && live.length < MAX_LIVE_LINKS) failure = sentenceFor(got);
		} catch {
			failure = sentenceFor('failed');
		} finally {
			busy = false;
		}
	}

	async function send() {
		if (!link) return;
		try {
			if (canShare) await navigator.share({ title: 'My ride', url: link });
			else {
				await navigator.clipboard.writeText(link);
				copied = true;
			}
		} catch {
			// The rider closed the share sheet, or the clipboard is not allowed: the link stays on screen.
		}
	}

	function done() {
		link = undefined;
		open = false;
	}

	async function revoke(rows: ShareRow[]) {
		if (busy) return;
		busy = true;
		failure = undefined;
		try {
			for (const row of rows) await revokeShare(session.store, row);
		} catch {
			failure = 'Couldn’t revoke the link. Try again.';
		} finally {
			await session.reloadShares().catch(() => undefined);
			busy = false;
		}
	}
</script>

<Sheet.Root bind:open>
	<Sheet.Content>
		<Sheet.Header><Sheet.Title>Share this ride</Sheet.Title></Sheet.Header>
		{#if failure}
			<Alert.Root variant="destructive">
				<Alert.Description>{failure}</Alert.Description>
			</Alert.Root>
		{/if}

		{#if link}
			<Card.Root>
				<Card.Header>
					<Card.Title level={3}>Your link</Card.Title>
					<Card.Description>It is shown only now. Send it before you close this.</Card.Description>
				</Card.Header>
				<Card.Content>
					<p class="break-all font-mono" data-share-link>{link}</p>
					{#if copied}<p role="status">Copied</p>{/if}
				</Card.Content>
				<Card.Footer>
					<FormActions class="w-full">
						<Button bind:ref={sendButton} onclick={send}>{canShare ? 'Share link' : 'Copy link'}</Button>
						<Button variant="outline" onclick={done}>Done</Button>
					</FormActions>
				</Card.Footer>
			</Card.Root>
		{:else if !online}
			<p>Sharing needs the phone online.</p>
		{:else if !recording}
			<p>A link can be made while the ride is recording.</p>
		{:else if live.length >= MAX_LIVE_LINKS}
			<p>This ride has {MAX_LIVE_LINKS} live links. Revoke one to make another.</p>
		{:else}
			{#if route}
				<RadioGroup.Root name="shows" legend="What the link shows" bind:value={shows}>
					<RadioGroup.Item value="figures">Figures only</RadioGroup.Item>
					<RadioGroup.Item value="location">Figures and the track on a map</RadioGroup.Item>
				</RadioGroup.Root>
			{/if}
			<p data-share-privacy>
				{#if withLocation}
					Anyone with the link sees this ride and nothing else of yours: your name, {o.identity.username}, the figures,
					and the track on a map with its start and its end hidden by your privacy distances, so the position they see
					trails you by the end distance or more, up to twice as much. They also see when the ride is paused. The map’s
					tile provider learns the viewer’s address and roughly where the ride is.
				{:else}
					Anyone with the link sees this ride and nothing else of yours: your name, {o.identity.username}, and the
					figures. No track and no position. They also see when the ride is paused.
				{/if}
			</p>
			{#if withLocation}
				<p>
					Someone who records this page during the whole ride can work out where you start and end. For a ride from or to
					home, choose Figures only.
				</p>
				<a href="/settings#sharing-privacy" class="flex min-h-11 items-center justify-self-start font-semibold underline">
					Sharing privacy in Settings
				</a>
			{/if}
			<Button disabled={busy} onclick={mint}>Create link</Button>
		{/if}

		{#if live.length > 0 || revoking.length > 0}
			<ul class="grid gap-2">
				{#each live as row (row.id)}
					<li class="flex flex-wrap items-center justify-between gap-2">
						<span class="min-w-0 grow basis-24">{words(row)}</span>
						<Button variant="outline" disabled={busy} onclick={() => revoke([row])}>Revoke</Button>
					</li>
				{/each}
				{#each revoking as row (row.id)}
					<li>
						{what(row)}:
						{online ? 'Revoking' : 'Will be revoked when you’re back online'}
					</li>
				{/each}
			</ul>
			{#if live.length > 1}
				<Button variant="outline" class="justify-self-start" disabled={busy} onclick={() => revoke(live)}>Revoke all</Button>
			{/if}
		{/if}
	</Sheet.Content>
</Sheet.Root>
