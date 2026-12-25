<script lang="ts">
	import { Checkbox, Input } from '@hom3lab/tenant-kit-ui';

	// A cue and, on its line, how often it is said: "Every 10 minutes". CSS alone shows the interval while the cue is
	// on, so it works without JavaScript; one that was refused stays in sight.
	let {
		name,
		label,
		checked,
		field,
		value,
		unit,
		error
	}: { name: string; label: string; checked: boolean; field: string; value: string; unit: string; error?: string } = $props();

	const hides = 'group-[:not(:has(:checked,[aria-invalid]))]:hidden';
</script>

<div class="group">
	<!-- 6rem holds "Distance", the longest word of a label: with less beside it, the interval takes its own line. -->
	<div class="flex flex-wrap items-center justify-between gap-x-3">
		<div class="max-w-max grow basis-24"><Checkbox {name} {checked}>{label}</Checkbox></div>
		<div class="flex flex-wrap items-center gap-1.5 {hides}">
			<span aria-hidden="true">Every</span>
			<Input
				id={field}
				name={field}
				class="w-14 text-center"
				inputmode="numeric"
				autocomplete="off"
				aria-label="{label}: every ({unit})"
				aria-describedby={error ? `${field}-error` : undefined}
				aria-invalid={error ? 'true' : undefined}
				{value}
			/>
			<span aria-hidden="true">{unit}</span>
		</div>
	</div>
	<p
		id="{field}-error"
		aria-live="polite"
		class="text-(length:--font-size-meta) font-(--control-weight) text-destructive empty:hidden {hides}"
	>{error ?? ''}</p>
</div>
