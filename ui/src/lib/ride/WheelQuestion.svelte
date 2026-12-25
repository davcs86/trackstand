<script lang="ts">
	import { Alert, Button, Card, Field, FormActions, Input, NativeSelect, Sheet } from '@hom3lab/tenant-kit-ui';
	import { parseWheel } from './profile-form.js';

	// The wheel size, confirmed on the ride screen before the first static ride (design § 3 "Settings").
	let { wheelMm, save }: { wheelMm: number; save: (wheelMm: number) => Promise<void> } = $props();

	/** Common tyres and their published rolling circumference in mm, as bike computers list them. */
	const TYRES: [name: string, mm: number][] = [
		['700×23C', 2096],
		['700×25C', 2105],
		['700×28C', 2136],
		['700×32C', 2155],
		['700×38C', 2180],
		['26×2.10', 2068],
		['29×2.1', 2288]
	];
	const tyre = (mm: string) => TYRES.find(([, size]) => String(size) === mm);

	let open = $state(false);
	let typed = $state('');
	let error = $state<string>();
	let failed = $state(false);
	let busy = $state(false);

	function change() {
		typed = String(wheelMm);
		error = undefined;
		failed = false;
		open = true;
	}

	async function confirm(mm: number) {
		if (busy) return;
		busy = true;
		failed = false;
		try {
			await save(mm);
			open = false;
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const { wheelMm: mm, errors } = parseWheel(new FormData(e.currentTarget as HTMLFormElement));
		error = errors.wheel_mm;
		if (!error) void confirm(mm);
	}
</script>

{#snippet failure()}
	{#if failed}
		<Alert.Root variant="destructive"><Alert.Description>Couldn’t save.</Alert.Description></Alert.Root>
	{/if}
{/snippet}

<Card.Root>
	<Card.Header>
		<Card.Title level={2}>Wheel {wheelMm} mm{tyre(String(wheelMm)) ? ` (${tyre(String(wheelMm))![0]})` : ''}</Card.Title>
		<Card.Description>A static ride counts its speed and distance from your wheel. Check the size once.</Card.Description>
	</Card.Header>
	<Card.Footer class="grid gap-3">
		{@render failure()}
		<FormActions class="w-full">
			<Button disabled={busy} onclick={() => confirm(wheelMm)}>Use this</Button>
			<Button variant="outline" disabled={busy} onclick={change}>Change</Button>
		</FormActions>
	</Card.Footer>
</Card.Root>

<Sheet.Root bind:open>
	<Sheet.Content>
		<Sheet.Header>
			<Sheet.Title>Wheel size</Sheet.Title>
			<Sheet.Description>The tyre size is printed on the side of the tyre.</Sheet.Description>
		</Sheet.Header>
		<form class="grid gap-4" novalidate onsubmit={submit}>
			<Field label="Tyre">
				{#snippet children(control)}
					<NativeSelect {...control} class="h-auto min-h-(--control-height) whitespace-normal" bind:value={() => (tyre(typed) ? typed : ''), (v) => (typed = v ?? '')}>
						{#each TYRES as [name, mm] (name)}
							<option value={String(mm)}>{name}, {mm} mm</option>
						{/each}
						<option value="">Another size</option>
					</NativeSelect>
				{/snippet}
			</Field>
			<Field label="Wheel size (mm)" hint="How far the bike rolls in one turn of the wheel" {error}>
				{#snippet children(control)}
					<Input {...control} name="wheel_mm" inputmode="numeric" autocomplete="off" bind:value={typed} />
				{/snippet}
			</Field>
			{@render failure()}
			<Sheet.Footer>
				<Button type="submit" size="lg" disabled={busy}>Save</Button>
				<Button variant="outline" size="lg" onclick={() => (open = false)}>Cancel</Button>
			</Sheet.Footer>
		</form>
	</Sheet.Content>
</Sheet.Root>
