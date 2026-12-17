<script lang="ts">
	import type { LayerGroup, Map as LeafletMap } from 'leaflet';
	import { segmentsOf } from '../ride/map.js';
	import type { TrackInput } from '../ride/track.js';
	import TrackLine from './TrackLine.svelte';

	// A ride's track on OpenStreetMap tiles (design § 7), in place of the drawn line once a tile has loaded. Without
	// JavaScript, without a tile URL, or when a tile fails, the drawn line stays (with a sentence for the failure).
	// Leaflet is imported only when there is a tile URL; tiles are asked for only for the view, never ahead of it.
	// rider: a shared ride (design § 9), whose points change at each refresh: one mark, the rider, on the last point;
	// the map is kept and redrawn, and refitted only when the track leaves the view.
	let {
		points,
		units = 'metric',
		tileUrl,
		rider = false
	}: { points: TrackInput[]; units?: 'metric' | 'imperial'; tileUrl: string; rider?: boolean } = $props();

	let container: HTMLDivElement | undefined = $state();
	let phase: 'line' | 'map' | 'failed' = $state('line');
	let drawn: ((track: TrackInput[]) => void) | undefined = $state();

	const COPYRIGHT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
	const COLOR = '#1d4ed8';
	// Derived, so a refresh that hands the same values (new objects) neither rebuilds the map nor asks for tiles again.
	const template = $derived(tileUrl);
	const hasPoints = $derived(points.length > 0);

	$effect(() => {
		const el = container;
		const url = template;
		if (!el || url === '' || !hasPoints) return;
		let map: LeafletMap | undefined;
		let gone = false;
		phase = 'line';
		(async () => {
			const [leaflet] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
			if (gone) return;
			const L = leaflet.default ?? leaflet;
			const m = (map = L.map(el, { attributionControl: false }));
			L.control.attribution({ prefix: false }).addAttribution(COPYRIGHT).addTo(m);
			// keepBuffer 0: nothing beyond the tiles in view; no cache-busting parameter is added to the URL. The tile
			// server gets the site's origin as the Referer, never the page's path or query (a share token).
			const tiles = L.tileLayer(url, {
				keepBuffer: 0,
				maxZoom: 19,
				updateWhenIdle: true,
				updateWhenZooming: false,
				referrerPolicy: 'strict-origin-when-cross-origin'
			});
			tiles.once('tileload', () => {
				if (gone) return;
				phase = 'map';
				m.invalidateSize();
			});
			// The first failure ends the map; the tiles still loading may fail too and must not remove it again.
			tiles.once('tileerror', () => {
				if (gone || !map) return;
				map.remove();
				map = undefined;
				drawn = undefined;
				phase = 'failed';
			});
			tiles.addTo(m);
			const layer: LayerGroup = L.layerGroup().addTo(m);
			let fitted = false;
			drawn = (track) => {
				if (!map || track.length === 0) return;
				layer.clearLayers();
				for (const s of segmentsOf(track)) L.polyline(s, { color: COLOR, weight: 4, interactive: false }).addTo(layer);
				const start = track[0];
				const end = track.at(-1)!;
				if (!rider)
					L.circleMarker([start.lat, start.lon], { radius: 7, color: '#fff', weight: 2, fillColor: COLOR, fillOpacity: 1, interactive: false }).addTo(layer);
				L.circleMarker([end.lat, end.lon], { radius: 7, color: COLOR, weight: 4, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(layer);
				const bounds = L.latLngBounds(track.map((p) => [p.lat, p.lon] as [number, number]));
				if (!fitted || !m.getBounds().contains(bounds)) m.fitBounds(bounds, { padding: [16, 16], maxZoom: 17 });
				fitted = true;
			};
		})();
		return () => {
			gone = true;
			drawn = undefined;
			map?.remove();
		};
	});

	$effect(() => {
		const track = points;
		drawn?.(track);
	});
</script>

<div class="relative">
	{#if phase !== 'map'}
		<TrackLine {points} {units} {rider} />
	{/if}
	{#if phase === 'failed'}
		<p class="mt-1 text-muted-foreground text-sm">The map couldn't load.</p>
	{/if}
	{#if tileUrl !== '' && phase !== 'failed'}
		<!-- Sized from the start so Leaflet can fit the track; hidden until a tile has loaded. -->
		<div
			bind:this={container}
			role="region"
			aria-label="Map of the ride"
			class={phase === 'map' ? 'aspect-[360/280] w-full overflow-hidden rounded-lg border' : 'pointer-events-none invisible absolute aspect-[360/280] w-full'}
		></div>
		{#if phase === 'map'}
			<p class="mt-1 text-muted-foreground text-sm">
				{rider ? 'Open dot: the rider, shown behind where they are.' : 'Start: filled dot. End: open dot.'}
			</p>
		{/if}
	{/if}
</div>
