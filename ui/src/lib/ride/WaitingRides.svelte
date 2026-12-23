<script lang="ts">
	import { offline } from '../offline/client.js';
	import { isUploaded, type RideRow } from './chunks.js';

	// One line above History while this phone holds rides the server does not have. Without a store there is none.
	let waiting = $state(0);

	$effect(() => {
		let gone = false;
		let stop: (() => void) | undefined;
		offline().then(
			(o) => {
				if (gone || 'reason' in o) return;
				const count = async () => {
					let n = 0;
					for (const row of await o.store.list<RideRow>('rides')) if (!(await isUploaded(o.store, row))) n++;
					waiting = n;
				};
				// The outbox moves with each part that is sent.
				stop = o.outbox.status.subscribe(() => void count().catch(() => undefined));
			},
			() => undefined
		);
		return () => {
			gone = true;
			stop?.();
		};
	});
</script>

{#if waiting > 0}
	<a href="/rides" class="flex min-h-11 items-center font-semibold underline">
		{waiting === 1 ? '1 ride is' : `${waiting} rides are`} only on this phone
	</a>
{/if}
