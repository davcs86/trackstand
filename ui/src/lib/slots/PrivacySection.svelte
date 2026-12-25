<script lang="ts">
	import { Button } from '@hom3lab/tenant-kit-ui';

	// Where Sharing privacy was before it moved to Settings (design § 9): only the way there.
	let {}: { data: unknown; form?: unknown } = $props();
</script>

<div class="grid justify-items-start gap-3">
	<p>Sharing privacy is in Settings now.</p>
	<Button href="/settings#sharing-privacy" variant="outline" class="text-center whitespace-normal">Open Settings</Button>
</div>
