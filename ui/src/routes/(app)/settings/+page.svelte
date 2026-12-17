<script lang="ts">
	import { Alert, Button, Card, Checkbox, Field, FormErrorSummary, Input, PageHeader, RadioGroup } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { READOUT_METRICS } from '../../../lib/ride/cue-form.js';
	import { ZONES } from '../../../lib/ride/profile-form.js';

	// Settings (design § 3): units, wheel, heart rate, auto-pause and the cue section, each its own form and action. Plain
	// form posts, so they work without JavaScript; the page then shows what the API holds.
	let { data, form } = $props();

	// The answer of the section's own action, else nothing: another section's refusal is not shown here.
	const mine = (section: string) => (form?.section === section ? form : undefined);
	const errorsOf = (section: string): Record<string, string> => mine(section)?.errors ?? {};
	// A refused form shows what was typed; otherwise what is stored.
	const typedOf = (section: string) => mine(section)?.values as Record<string, string | string[]> | undefined;
	const on = (section: string, field: string, stored: boolean) => {
		const typed = typedOf(section);
		return typed ? typed[field] !== undefined : stored;
	};
	const value = (section: string, field: string, stored: number) => {
		const typed = typedOf(section);
		return typed && typeof typed[field] === 'string' ? (typed[field] as string) : String(stored);
	};
	const metric = (m: string) => {
		const typed = typedOf('cues');
		return typed ? (typed.readout_metric as string[] | undefined)?.includes(m) === true : (data.cues.readoutMetrics as string[]).includes(m);
	};
	const unitWord = $derived(data.units === 'imperial' ? 'miles' : 'kilometres');
	const summary = (section: string, fields: string[]) =>
		fields.flatMap((field) => {
			const message = errorsOf(section)[field];
			return message ? [{ field, message }] : [];
		});
	const floorFields = ZONES.map((z) => `zone_floor_${z}`);
	const floorStored = (z: number) => data.zoneFloors[z - 1];
</script>

<svelte:head><title>Settings · {appName}</title></svelte:head>

<PageHeader title="Settings" />

<div class="grid gap-4 xl:mx-auto xl:w-[448px]">
	{#if form?.saved}
		<Alert.Root><Alert.Description>Saved.</Alert.Description></Alert.Root>
	{/if}
	{#if form?.refused}
		<Alert.Root variant="destructive"><Alert.Description>{form.refused}</Alert.Description></Alert.Root>
	{/if}
	{#if form?.stale}
		<Alert.Root variant="destructive"><Alert.Description>{form.stale}</Alert.Description></Alert.Root>
	{/if}
	
	<!-- The key restarts the forms when the stored settings change, so a stale save shows the new values. -->
	{#key data.version}
		<form method="POST" action="?/units" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Units</Card.Title>
					<Card.Description>Changing them converts the distance cue's interval, rounded to a whole number.</Card.Description>
				</Card.Header>
				<Card.Content>
					<RadioGroup.Root name="units" legend="Distances and speeds in" value={data.units}>
						<RadioGroup.Item value="metric">Metric</RadioGroup.Item>
						<RadioGroup.Item value="imperial">Imperial</RadioGroup.Item>
					</RadioGroup.Root>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>

		<form method="POST" action="?/wheel" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<FormErrorSummary errors={summary('wheel', ['wheel_mm'])} title="Check the fields with a message." />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Wheel</Card.Title>
					<Card.Description>The rolling circumference of your wheel with its tyre. Saving it confirms it: a ride cannot start before.</Card.Description>
				</Card.Header>
				<Card.Content>
					<Field id="wheel_mm" label="Wheel size (mm)" error={errorsOf('wheel').wheel_mm}>
						{#snippet children(control)}
							<Input {...control} name="wheel_mm" inputmode="numeric" autocomplete="off" value={value('wheel', 'wheel_mm', data.wheelMm)} />
						{/snippet}
					</Field>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>

		<form method="POST" action="?/heart" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<FormErrorSummary errors={summary('heart', ['max_hr', ...floorFields])} title="Check the fields with a message." />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Heart rate</Card.Title>
					<Card.Description>Each zone starts at its floor, in beats per minute, and the floors rise.</Card.Description>
				</Card.Header>
				<Card.Content class="flex flex-col gap-3.5">
					<Field id="max_hr" label="Maximum heart rate (bpm)" error={errorsOf('heart').max_hr}>
						{#snippet children(control)}
							<Input {...control} name="max_hr" inputmode="numeric" autocomplete="off" value={value('heart', 'max_hr', data.maxHr)} />
						{/snippet}
					</Field>
					{#each ZONES as z (z)}
						<Field id="zone_floor_{z}" label="Zone {z} starts at (bpm)" error={errorsOf('heart')[`zone_floor_${z}`]}>
							{#snippet children(control)}
								<Input {...control} name="zone_floor_{z}" inputmode="numeric" autocomplete="off" value={value('heart', `zone_floor_${z}`, floorStored(z))} />
							{/snippet}
						</Field>
					{/each}
					<Button type="submit" name="intent" value="fill" variant="outline">Set from maximum heart rate</Button>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>

		<form method="POST" action="?/autopause" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Auto-pause</Card.Title>
				</Card.Header>
				<Card.Content>
					<Checkbox name="auto_pause" checked={data.autoPause}>Pause automatically when stopped</Checkbox>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>
	{/key}

	{#key data.version}
		<form method="POST" action="?/cues" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<FormErrorSummary errors={summary('cues', ['distance_every', 'time_every_min', 'readout_every_min', 'readout_metric'])} title="Check the fields with a message." />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Spoken cues</Card.Title>
					<Card.Description>Each cue is said in the phone's own voice while you ride. They state facts only.</Card.Description>
				</Card.Header>
				<Card.Content class="flex flex-col gap-3.5">
					<Checkbox name="distance_on" checked={on('cues', 'distance_on', data.cues.distanceOn)}>Distance</Checkbox>
					<Field id="distance_every" label="Distance: every ({unitWord})" error={errorsOf('cues').distance_every}>
						{#snippet children(control)}
							<Input {...control} name="distance_every" inputmode="numeric" autocomplete="off" value={value('cues', 'distance_every', data.cues.distanceEvery)} />
						{/snippet}
					</Field>

					<Checkbox name="time_on" checked={on('cues', 'time_on', data.cues.timeOn)}>Time</Checkbox>
					<Field id="time_every_min" label="Time: every (minutes)" error={errorsOf('cues').time_every_min}>
						{#snippet children(control)}
							<Input {...control} name="time_every_min" inputmode="numeric" autocomplete="off" value={value('cues', 'time_every_min', data.cues.timeEveryMin)} />
						{/snippet}
					</Field>

					<Checkbox name="zone_on" checked={on('cues', 'zone_on', data.cues.zoneOn)}>Heart-rate zone changes</Checkbox>
					<Checkbox name="sensor_on" checked={on('cues', 'sensor_on', data.cues.sensorOn)}>A sensor lost or back</Checkbox>

					<Checkbox name="readout_on" checked={on('cues', 'readout_on', data.cues.readoutOn)}>Readout</Checkbox>
					<Field id="readout_every_min" label="Readout: every (minutes)" error={errorsOf('cues').readout_every_min}>
						{#snippet children(control)}
							<Input {...control} name="readout_every_min" inputmode="numeric" autocomplete="off" value={value('cues', 'readout_every_min', data.cues.readoutEveryMin)} />
						{/snippet}
					</Field>
					<fieldset class="grid gap-1" aria-describedby={errorsOf('cues').readout_metric ? 'readout_metric-error' : undefined}>
						<legend class="text-(length:--font-size-secondary-sm) text-muted-foreground">Readout says</legend>
						{#each READOUT_METRICS as m (m.value)}
							<Checkbox name="readout_metric" value={m.value} checked={metric(m.value)}>{m.label}</Checkbox>
						{/each}
						{#if errorsOf('cues').readout_metric}
							<p id="readout_metric-error" class="text-(length:--font-size-meta) font-semibold text-destructive">{errorsOf('cues').readout_metric}</p>
						{/if}
					</fieldset>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>
	{/key}
</div>
