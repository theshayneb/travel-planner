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
	/**
	 * Extra tile detail, 0–2: how many zoom levels deeper the tiles are fetched than the map is shown at. Each level
	 * halves a tile's size on screen, so a map shown larger than its canvas (wide panes, high-density phone screens)
	 * stays sharp instead of being stretched. See `detailFor`.
	 */
	detail?: number;
}

/** Tile detail needed for a map shown `shownWidth` CSS px wide on a screen with `pixelRatio`, for a `width` canvas. */
export function detailFor(shownWidth: number, pixelRatio: number, width: number): number {
	const scale = (shownWidth * Math.max(1, pixelRatio)) / width;
	return Math.max(0, Math.min(2, Math.ceil(Math.log2(scale) - 0.15)));
}

/** What the map shows: a zoom level and the centre, in world pixels at that zoom. */
export interface MapView {
	zoom: number;
	x: number;
	y: number;
}

export const MIN_ZOOM = 2;
export const MAX_ZOOM = 18;

/** The view that fits every point on a `width`×`height` canvas. Null when there are no points. */
export function fitView(points: [number, number][], opts: LayoutOptions): MapView | null {
	if (!points.length) return null;
	const { width, height } = opts;
	const padding = opts.padding ?? 28;
	const maxZoom = opts.maxZoom ?? 15;
	const minZoom = opts.minZoom ?? MIN_ZOOM;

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
	return {
		zoom,
		x: (Math.max(...px.map(p => p.x)) + Math.min(...px.map(p => p.x))) / 2,
		y: (Math.max(...px.map(p => p.y)) + Math.min(...px.map(p => p.y))) / 2,
	};
}

/**
 * Zooms in (`delta` > 0) or out by whole levels, keeping the map point under (`anchorX`, `anchorY`) — canvas pixels,
 * e.g. the mouse — where it is. The canvas centre is the anchor for the zoom buttons.
 */
export function zoomView(view: MapView, delta: number, anchorX: number, anchorY: number, width: number, height: number): MapView {
	const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom + Math.round(delta)));
	const f = 2 ** (zoom - view.zoom);
	return {
		zoom,
		x: (view.x - width / 2 + anchorX) * f - anchorX + width / 2,
		y: (view.y - height / 2 + anchorY) * f - anchorY + height / 2,
	};
}

/** Moves the map with a drag of (`dx`, `dy`) canvas pixels. */
export function panView(view: MapView, dx: number, dy: number): MapView {
	return { zoom: view.zoom, x: view.x - dx, y: view.y - dy };
}

/** Tiles and marker positions for a view. */
export function layoutView(points: [number, number][], view: MapView, opts: LayoutOptions): MapLayout {
	const { width, height } = opts;
	const { zoom } = view;
	const px = points.map(([lat, lng]) => project(lat, lng, zoom));
	const originX = view.x - width / 2;
	const originY = view.y - height / 2;
	// Tiles from `detail` zoom levels deeper, each covering a smaller square of the canvas.
	const tileZoom = Math.min(19, zoom + Math.max(0, Math.min(2, Math.round(opts.detail ?? 0))));
	const size = TILE / 2 ** (tileZoom - zoom);
	const count = 2 ** tileZoom;

	const tiles: MapTile[] = [];
	for (let ty = Math.floor(originY / size); ty <= Math.floor((originY + height) / size); ty++) {
		if (ty < 0 || ty >= count) continue;
		for (let tx = Math.floor(originX / size); tx <= Math.floor((originX + width) / size); tx++) {
			const wrapped = ((tx % count) + count) % count;
			tiles.push({
				url: tileUrl(opts.tiles || DEFAULT_TILES, wrapped, ty, tileZoom),
				left: ((tx * size - originX) / width) * 100,
				top: ((ty * size - originY) / height) * 100,
				width: (size / width) * 100,
				height: (size / height) * 100,
			});
		}
	}

	return {
		zoom,
		tiles,
		points: px.map(p => ({ left: ((p.x - originX) / width) * 100, top: ((p.y - originY) / height) * 100 })),
	};
}

/** Fits every point on a `width`×`height` canvas. Null when there are no points. */
export function layoutMap(points: [number, number][], opts: LayoutOptions): MapLayout | null {
	const view = fitView(points, opts);
	return view ? layoutView(points, view, opts) : null;
}

/** The map point at world pixel (`x`, `y`) at `zoom`: the reverse of `project`. */
export function unproject(x: number, y: number, zoom: number): [number, number] {
	const size = TILE * 2 ** zoom;
	const lng = (x / size) * 360 - 180;
	const n = Math.PI - (2 * Math.PI * y) / size;
	const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI;
	return [lat, lng];
}

/** The map point under canvas pixel (`cx`, `cy`) in a view. */
export function pointAt(view: MapView, cx: number, cy: number, width: number, height: number): [number, number] {
	return unproject(view.x - width / 2 + cx, view.y - height / 2 + cy, view.zoom);
}
