<script lang="ts">
	import { Alert, Button, Card, RadioGroup } from '@hom3lab/tenant-kit-ui';
	import type { Offline } from '../offline/client.js';
	import { RideKind } from '../gen/trackstand/v1/rides_pb.js';
	import type { RideRow } from './chunks.js';
	import type { RideSession } from './session.js';
	import { liveLinks, MAX_LIVE_LINKS, mintShare, revokeShare } from './shares.js';

	// Sharing a ride in progress (design § 9): mint a link while recording and online, see it once, revoke it. The
	// token lives only in this component's state while the link is shown; it is never stored, logged or put in an
	// attribute.
	let { session, o, recording, nowMs }: { session: RideSession; o: Offline; recording: boolean; nowMs: number } = $props();

	const shares = $derived(session.shares);
	const live = $derived(liveLinks($shares, nowMs));
	const revoking = $derived($shares.filter((r) => r.revoked && r.expiresAt > nowMs));
	const route = $derived(session.kind === RideKind.ROUTE);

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
		const stop = o.outbox.status.subscribe(() => void session.reloadShares().catch(() => undefined));
		return () => {
			removeEventListener('online', update);
			removeEventListener('offline', update);
			stop();
		};
	});

	const withLocation = $derived(route && shows === 'location');
	const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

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
			if (got === 'refused') failure = "A link can't be made for this ride: it has 5 live links, or it has finished.";
			else if (got === 'failed') failure = "Couldn't make a link. Try again.";
			else link = `${location.origin}/share?t=${got.token}`;
			await session.reloadShares();
		} catch {
			failure = "Couldn't make a link. Try again.";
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

	async function revoke(id: string) {
		const row = $shares.find((r) => r.id === id);
		if (!row || busy) return;
		busy = true;
		failure = undefined;
		try {
			await revokeShare(session.store, row);
			await session.reloadShares();
		} catch {
			failure = "Couldn't revoke the link. Try again.";
		} finally {
			busy = false;
		}
	}
</script>

<section aria-labelledby="share" class="grid gap-2">
	<h2 id="share" class="text-(length:--font-size-section) font-(--heading-weight)">Share this ride</h2>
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
			<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
				<Button onclick={send}>{canShare ? 'Share link' : 'Copy link'}</Button>
				<Button variant="outline" onclick={() => (link = undefined)}>Done</Button>
			</Card.Footer>
		</Card.Root>
	{:else if !online}
		<Button disabled>Share this ride</Button>
		<p>Sharing needs the phone online.</p>
	{:else if !recording}
		<Button disabled>Share this ride</Button>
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
				trails you by the end distance. The map's tile provider learns the viewer's address and roughly where the
				ride is.
			{:else}
				Anyone with the link sees this ride and nothing else of yours: your name, {o.identity.username}, and the
				figures. No track and no position.
			{/if}
		</p>
		<Button disabled={busy} onclick={mint}>Share this ride</Button>
	{/if}

	{#if live.length > 0 || revoking.length > 0}
		<ul class="grid gap-2">
			{#each live as row (row.id)}
				<li class="flex flex-wrap items-center justify-between gap-2">
					<span>{row.withLocation ? 'With location' : 'Figures only'}, ends {time(row.expiresAt)}</span>
					<Button variant="outline" disabled={busy} onclick={() => revoke(row.id)}>Revoke</Button>
				</li>
			{/each}
			{#each revoking as row (row.id)}
				<li>
					{row.withLocation ? 'With location' : 'Figures only'}:
					{online ? 'Revoking' : "Will be revoked when you're back online"}
				</li>
			{/each}
		</ul>
	{/if}
</section>
