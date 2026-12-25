<script lang="ts">
	import type { LayerGroup, Map as LeafletMap } from 'leaflet';
	import { gapsOf, segmentsOf } from '../ride/map.js';
	import { legendOf, type TrackInput, type TrackOf } from '../ride/track.js';
	import TrackLine from './TrackLine.svelte';

	// A ride's track on OpenStreetMap tiles (design § 7), in place of the drawn line once a tile has loaded. Without
	// JavaScript, without a tile URL, or when a tile fails, the drawn line stays (with a sentence for the failure).
	// Leaflet is imported only when there is a tile URL; tiles are asked for only for the view, never ahead of it.
	// of: a shared ride (design § 9) has its marks on the first and the last point shown, and its points change at each
	// refresh: the map is kept and redrawn, and refitted only when the track leaves the view.
	let {
		points,
		units = 'metric',
		tileUrl,
		of = 'ride'
	}: { points: TrackInput[]; units?: 'metric' | 'imperial'; tileUrl: string; of?: TrackOf } = $props();

	let container: HTMLDivElement | undefined = $state();
	let phase: 'line' | 'map' | 'failed' = $state('line');
	let drawn: ((track: TrackInput[]) => void) | undefined = $state();

	const COPYRIGHT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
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
				for (const s of segmentsOf(track)) L.polyline(s, { className: 'track-line', weight: 4, interactive: false }).addTo(layer);
				for (const g of gapsOf(track))
					L.polyline(g, { className: 'track-line', weight: 3, dashArray: '10 7', lineCap: 'butt', interactive: false }).addTo(layer);
				const start = track[0];
				const end = track.at(-1)!;
				L.circleMarker([start.lat, start.lon], { className: 'track-start', radius: 7, weight: 2, fillOpacity: 1, interactive: false }).addTo(layer);
				const square = L.divIcon({ className: 'track-end', iconSize: [14, 14] });
				L.marker([end.lat, end.lon], { icon: square, interactive: false, keyboard: false }).addTo(layer);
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
		<TrackLine {points} {units} {of} />
	{/if}
	{#if phase === 'failed'}
		<p class="mt-1 text-muted-foreground text-sm">The map couldn’t load.</p>
	{/if}
	{#if tileUrl !== '' && phase !== 'failed'}
		<!-- Sized from the start so Leaflet can fit the track; hidden until a tile has loaded. Never lower than the zoom
		     buttons (106 px) and three lines of attribution. -->
		<div
			class="aspect-[360/280] min-h-[calc(106px+3.5rem)] w-full overflow-hidden rounded-lg border {phase === 'map'
				? 'relative isolate'
				: 'pointer-events-none invisible absolute'}"
		>
			<!-- Leaflet adds its classes to this element: a class that changes here would take them off again. -->
			<div bind:this={container} role="region" aria-label="Map of the ride" class="map size-full"></div>
		</div>
		{#if phase === 'map'}
			<p class="mt-1 text-muted-foreground text-sm">{legendOf(of, points)}</p>
		{/if}
	{/if}
</div>

<style>
	/* Leaflet's stylesheet loads after the app's: each rule here is more specific than the one it replaces. */
	.map :global(img) {
		max-width: none;
	}
	/* 44 px at every text size: their signs do not grow with it, and larger ones would lie under the attribution. */
	.map :global(.leaflet-bar a.leaflet-control-zoom-in),
	.map :global(.leaflet-bar a.leaflet-control-zoom-out) {
		width: 44px;
		height: 44px;
		line-height: 44px;
	}
	.map :global(.leaflet-control-attribution.leaflet-control),
	.map :global(.leaflet-control-attribution.leaflet-control a) {
		background: var(--card);
		color: var(--card-foreground);
	}
	.map :global(.leaflet-control-attribution.leaflet-control a) {
		text-decoration: underline;
	}
	.map :global(.track-line) {
		stroke: var(--map-line);
	}
	.map :global(.track-start) {
		fill: var(--map-line);
		stroke: var(--map-mark);
	}
	.map :global(.track-end) {
		border: 4px solid var(--map-line);
		background: var(--map-mark);
	}
</style>
