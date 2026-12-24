<script lang="ts">
	import { Alert, Button } from '@hom3lab/tenant-kit-ui';
	import type { Told } from './told.js';

	// Beside the pressed button of a form that no FormFrame holds: a write that did not happen (DESIGN 4.3, 8.2).
	let { told }: { told?: Told } = $props();
</script>

{#if told}
	<Alert.Root variant="destructive">
		<Alert.Description><strong>{told.title}</strong> {told.sentence}</Alert.Description>
		{#if told.offer === 'sign-in'}
			<!-- A new tab, so what was typed stays here, and a ride goes on. -->
			<Button variant="outline" href="/login" target="_blank">Sign in</Button>
		{:else if told.offer === 'reload'}
			<Button variant="outline" onclick={() => location.reload()}>Reload</Button>
		{/if}
	</Alert.Root>
{/if}
