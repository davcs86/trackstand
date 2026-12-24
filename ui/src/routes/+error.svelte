<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { ErrorScreen } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../lib/app.js';
	import { offlineEntries } from '../lib/offline/entries.js';
	import { rideActive } from '../lib/ride/active.js';

	/** The title the kit gives the error (DESIGN 8.3), which a notice would replace. */
	const title = $derived.by(() => {
		const { status, error } = page;
		if (error && !navigator.onLine) return 'No connection';
		if (status === 403 || status === 404) return 'Page not found';
		return status === 503 || status === 504 ? 'Can’t reach the server' : 'Something went wrong';
	});
</script>

<!-- Every page's error, outside the shell. With the API down the session check fails before a page is chosen, and
     src/error.html is shown instead. -->
{#if $rideActive}
	<!-- "Try again" could load the page, which ends the recording. -->
	<ErrorScreen
		{appName}
		notice={{ title, text: 'Your ride goes on.', action: 'Back to the ride' }}
		onRetry={() => goto('/ride')}
	/>
{:else}
	<ErrorScreen
		{appName}
		status={page.status}
		message={page.error?.message}
		onRetry={refreshAll}
		entries={$offlineEntries}
	/>
{/if}
