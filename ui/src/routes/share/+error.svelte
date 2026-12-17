<script lang="ts">
	import { page } from '$app/state';
	import { PageHeader } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../lib/app.js';

	// One page for every link that cannot be shown (design § 9): the same words whatever the cause.
</script>

<svelte:head>
	<title>Shared ride · {appName}</title>
</svelte:head>

<main class="mx-auto grid max-w-[448px] gap-4.5 p-4">
	{#if page.status === 404}
		<PageHeader title="This link has ended" description="It was revoked, it expired, or it never existed." />
	{:else}
		<PageHeader title="The ride can't be shown right now" description="Try again in a moment." />
	{/if}
</main>
