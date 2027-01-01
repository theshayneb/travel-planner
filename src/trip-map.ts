/**
 * A small, static map of a trip's places: picks the zoom that fits every point, then lays out the map tiles and
 * markers on a fixed canvas. Positions are returned as percentages of the canvas, so the card scales to any width.
 * Pure: no DOM, no Obsidian.
 */

export const TILE = 256;

export interface MapTile {
	url: string;
	/** Position and size as % of the canvas's width (left, width) and height (top, height). */
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface MapLayout {
	zoom: number;
	tiles: MapTile[];
	/** One per input point, in the same order, as % of the canvas. */
	points: { left: number; top: number }[];
}

/** Web Mercator pixel position at a zoom level. */
export function project(lat: number, lng: number, zoom: number): { x: number; y: number } {
	const scale = TILE * 2 ** zoom;
	const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
	const sin = Math.sin((clamped * Math.PI) / 180);
	return {
		x: ((lng + 180) / 360) * scale,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
	};
}

/** OpenStreetMap's own tiles: free, no API key. */
export const DEFAULT_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

/** Fills a tile address template: {z}, {x}, {y}, and {s} (a, b or c) for providers that spread load over servers. */
export function tileUrl(template: string, x: number, y: number, z: number): string {
	return template
		.replace(/\{z\}/g, String(z))
		.replace(/\{x\}/g, String(x))
		.replace(/\{y\}/g, String(y))
		.replace(/\{s\}/g, "abc"[(x + y) % 3]);
}

export interface LayoutOptions {
	width: number;
	height: number;
	/** Space kept between the outermost markers and the edge, in px. */
	padding?: number;
	/** Zoom used for a single place (and the most zoomed-in ever used). */
	maxZoom?: number;
	minZoom?: number;
	/** Tile address template; OpenStreetMap by default. */
	tiles?: string;
}

/** Fits every point on a `width`×`height` canvas. Null when there are no points. */
export function layoutMap(points: [number, number][], opts: LayoutOptions): MapLayout | null {
	if (!points.length) return null;
	const { width, height } = opts;
	const padding = opts.padding ?? 28;
	const maxZoom = opts.maxZoom ?? 15;
	const minZoom = opts.minZoom ?? 2;

	// The most zoomed-in level at which every point still fits inside the padded canvas.
	let zoom = minZoom;
	for (let z = maxZoom; z >= minZoom; z--) {
		const px = points.map(([lat, lng]) => project(lat, lng, z));
		const spanX = Math.max(...px.map(p => p.x)) - Math.min(...px.map(p => p.x));
		const spanY = Math.max(...px.map(p => p.y)) - Math.min(...px.map(p => p.y));
		if (spanX <= width - 2 * padding && spanY <= height - 2 * padding) {
			zoom = z;
			break;
		}
	}

	const px = points.map(([lat, lng]) => project(lat, lng, zoom));
	const centerX = (Math.max(...px.map(p => p.x)) + Math.min(...px.map(p => p.x))) / 2;
	const centerY = (Math.max(...px.map(p => p.y)) + Math.min(...px.map(p => p.y))) / 2;
	const originX = centerX - width / 2;
	const originY = centerY - height / 2;
	const count = 2 ** zoom;

	const tiles: MapTile[] = [];
	for (let ty = Math.floor(originY / TILE); ty <= Math.floor((originY + height) / TILE); ty++) {
		if (ty < 0 || ty >= count) continue;
		for (let tx = Math.floor(originX / TILE); tx <= Math.floor((originX + width) / TILE); tx++) {
			const wrapped = ((tx % count) + count) % count;
			tiles.push({
				url: tileUrl(opts.tiles || DEFAULT_TILES, wrapped, ty, zoom),
				left: ((tx * TILE - originX) / width) * 100,
				top: ((ty * TILE - originY) / height) * 100,
				width: (TILE / width) * 100,
				height: (TILE / height) * 100,
			});
		}
	}

	return {
		zoom,
		tiles,
		points: px.map(p => ({ left: ((p.x - originX) / width) * 100, top: ((p.y - originY) / height) * 100 })),
	};
}
