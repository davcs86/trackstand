<script lang="ts">
	import { Card, Collapsible, Table } from '@hom3lab/tenant-kit-ui';
	import { formatDuration } from '../ride/units.js';

	// One ride metric over time, drawn as SVG (design § 6): works on the server and without JavaScript. The line is
	// lifted wherever a value is missing and across paused time (a step far larger than the usual one), never joined.
	type Point = { t: number; v: number | undefined };
	let {
		title,
		unit,
		points,
		decimals = 0,
		figures
	}: {
		/** "Speed": the chart's heading and its accessible name with " over time". */
		title: string;
		/** "km/h": drawn beside the axis. */
		unit: string;
		/** Seconds since the start, and the value in the display unit. */
		points: Point[];
		decimals?: number;
		/** The ride's own average and highest in the display unit; moving: the average leaves out the stops. */
		figures?: { average: number; highest: number; moving?: boolean };
	} = $props();

	// The line alone is scaled with the picture: the labels are text of the page beside it, at their own size.
	const W = 304;
	const H = 142;
	const uid = $props.id();
	const summaryId = `${uid}-summary`;

	const known = $derived(points.filter((p): p is { t: number; v: number } => p.v !== undefined));
	const fmt = (v: number) => v.toFixed(decimals);

	function niceStep(rough: number): number {
		const p = 10 ** Math.floor(Math.log10(rough));
		for (const m of [1, 2, 5, 10]) if (m * p >= rough) return m * p;
		return 10 * p;
	}

	const axis = $derived.by(() => {
		const values = known.map((p) => p.v);
		let lo = Math.min(...values);
		let hi = Math.max(...values);
		if (hi - lo < 1e-9) {
			lo -= 1;
			hi += 1;
		}
		const step = niceStep((hi - lo) / 3);
		const from = Math.floor(lo / step) * step;
		const to = Math.ceil(hi / step) * step;
		const ticks: number[] = [];
		for (let v = from; v <= to + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
		return { from, to, ticks };
	});

	const tEnd = $derived(Math.max(1, points.at(-1)?.t ?? 1));
	const x = (t: number) => (t / tEnd) * W;
	const y = (v: number) => (1 - (v - axis.from) / (axis.to - axis.from)) * H;

	// The usual step between points is the median; paused time is a step well beyond it.
	const gapAfter = $derived.by(() => {
		const dts = points.slice(1).map((p, i) => p.t - points[i].t).sort((a, b) => a - b);
		const step = dts.length === 0 ? 1 : dts[Math.floor(dts.length / 2)];
		return Math.max(step * 2.5, step + 2);
	});

	const path = $derived.by(() => {
		let d = '';
		let run = 0;
		let prev: Point | undefined;
		const close = () => {
			if (run === 1) d += 'h0';
		};
		for (const p of points) {
			if (p.v === undefined) {
				close();
				run = 0;
			} else if (run > 0 && prev !== undefined && p.t - prev.t <= gapAfter) {
				d += ` L${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
				run++;
			} else {
				close();
				d += `${d ? ' ' : ''}M${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
				run = 1;
			}
			prev = p.v === undefined ? undefined : p;
		}
		close();
		return d;
	});

	// Without a summary of the ride (it is still recording) the points are all there is.
	const summary = $derived.by(() => {
		const values = known.map((p) => p.v);
		const { average, highest, moving } = figures ?? {
			average: values.reduce((a, b) => a + b, 0) / values.length,
			highest: Math.max(...values)
		};
		return `${title}: lowest ${fmt(Math.min(...values))} ${unit}, average${moving ? ', moving,' : ''} ${fmt(average)} ${unit}, highest ${fmt(highest)} ${unit}.`;
	});
</script>

<Card.Root tier="summary">
	<Card.Header>
		<Card.Title level={2}>{title}</Card.Title>
	</Card.Header>
	<Card.Content class="flex flex-col gap-3">
		{#if known.length < 2}
			<p class="text-muted-foreground">Not enough {title.toLowerCase()} readings to draw a chart.</p>
		{:else}
			<div
				role="img"
				aria-label="{title} over time"
				aria-describedby={summaryId}
				class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-1.5 text-(length:--font-size-meta-sm) leading-4 text-muted-foreground tabular-nums"
			>
				<span class="mb-3 text-right">{unit}</span>
				<!-- The ticks stand at equal steps: spread from half a line above the plot to half a line below it. -->
				<div class="col-start-1 -my-2 flex flex-col-reverse justify-between text-right">
					{#each axis.ticks as tick (tick)}<span>{fmt(tick)}</span>{/each}
				</div>
				<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" class="aspect-[304/142] min-h-20 w-full overflow-visible">
					{#each axis.ticks as tick (tick)}
						<line x1="0" x2={W} y1={y(tick)} y2={y(tick)} class="stroke-border" stroke-width="1" vector-effect="non-scaling-stroke" />
					{/each}
					<path
						data-series
						d={path}
						fill="none"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
						vector-effect="non-scaling-stroke"
						class="stroke-primary"
					/>
				</svg>
				<div class="col-start-2 mt-3 flex flex-wrap gap-x-2"><span>0:00</span><span class="ml-auto">{formatDuration(tEnd)}</span></div>
			</div>
			<p id={summaryId} class="text-muted-foreground tabular-nums">{summary}</p>
			<Collapsible.Root>
				<Collapsible.Trigger>Chart data</Collapsible.Trigger>
				<Collapsible.Content class="pb-3.5">
					<Table.Root label="{title} readings">
						<Table.Header>
							<Table.Row>
								<Table.Head>Time</Table.Head>
								<Table.Head>{title} ({unit})</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each known as p (p.t)}
								<Table.Row>
									<Table.Cell>{formatDuration(p.t)}</Table.Cell>
									<Table.Cell>{fmt(p.v)}</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</Collapsible.Content>
			</Collapsible.Root>
		{/if}
	</Card.Content>
</Card.Root>
