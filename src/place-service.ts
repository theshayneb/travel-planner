/**
 * The requests behind "find a place": Foursquare (with the key saved in Travel Planner, or else the one Better
 * Calendars already has), OpenStreetMap when there's no key, and following Google Maps' short links.
 */
import { App, moment, requestUrl } from "obsidian";
import { lookupUrl, parseResults } from "./lookup";
import {
	FoundPlace, fromFoursquare, fromLookup, isShortLink, LatLng, parseShared, rankFound, readMapsPage, readMapsUrl, SharedPlace,
} from "./place-search";

const PLACES_API = "https://places-api.foursquare.com/places/search";
const PLACES_VERSION = "2025-06-17";
const FIELDS = "name,latitude,longitude,location,categories,distance,website";
const OSM_AGENT = "Obsidian-Travel-Planner/1.0 (https://github.com/theshayneb/travel-planner)";

export interface PlaceFinder {
	/** Whether Foursquare is used (else OpenStreetMap). */
	source: "foursquare" | "openstreetmap";
	/** What was pasted (Google Maps' Share text, a link, or a name), best match first. */
	find(text: string, near: LatLng | null, area?: string): Promise<{ shared: SharedPlace; places: FoundPlace[] }>;
	/** Places at a spot on the map, nearest first. */
	at(spot: LatLng): Promise<FoundPlace[]>;
	/** Places matching `query` around `near` (the map's middle). */
	search(query: string, near: LatLng | null): Promise<FoundPlace[]>;
}

/** The Foursquare key: this plugin's own setting, else Better Calendars' (same vault, same person). */
export function foursquareKey(app: App, own: string): string {
	if (own.trim()) return own.trim();
	const plugins = (app as unknown as { plugins?: { plugins?: Record<string, { settings?: { fsqApiKey?: unknown } }> } }).plugins?.plugins;
	const theirs = plugins?.["better-calendars"]?.settings?.fsqApiKey;
	return typeof theirs === "string" ? theirs.trim() : "";
}

async function foursquare(key: string, opts: { near: LatLng | null; query?: string; limit?: number; radius?: number; nearText?: string }): Promise<FoundPlace[]> {
	const params = new URLSearchParams({ fields: FIELDS, limit: String(opts.limit ?? 10) });
	if (opts.near) {
		params.set("ll", `${opts.near.lat},${opts.near.lng}`);
		if (opts.radius) params.set("radius", String(opts.radius));
		if (!opts.query) params.set("sort", "DISTANCE");
	}
	if (opts.query) params.set("query", opts.query);
	if (!opts.near && opts.nearText?.trim()) params.set("near", opts.nearText.trim());
	let res;
	try {
		res = await requestUrl({
			url: `${PLACES_API}?${params.toString()}`,
			headers: { Authorization: `Bearer ${key}`, "X-Places-Api-Version": PLACES_VERSION, Accept: "application/json" },
			throw: false,
		});
	} catch (e) {
		const raw = e instanceof Error ? e.message : String(e);
		// Foursquare cuts off the answer to a rejected key (see Better Calendars).
		if (/end of stream|transfer closed|protocol|content[_ ]length|ECONNRESET|hang up/i.test(raw)) throw new Error("Foursquare didn't accept the key. Check it under Settings → Map.");
		throw new Error(`Couldn't reach Foursquare (${raw}).`);
	}
	if (res.status === 401 || res.status === 403) throw new Error("Foursquare didn't accept the key. Check it under Settings → Map.");
	if (res.status >= 400) throw new Error(`Foursquare said ${res.status}.`);
	return fromFoursquare(res.json);
}

async function osmSearch(query: string, near: LatLng | null): Promise<FoundPlace[]> {
	let url = lookupUrl(query, "", 8);
	if (near) {
		const d = 0.15;
		url += `&viewbox=${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`;
	}
	const res = await requestUrl({ url, headers: { "User-Agent": OSM_AGENT, "Accept-Language": moment.locale() || "en" } });
	return fromLookup(parseResults(res.json), near);
}

async function osmAt(spot: LatLng): Promise<FoundPlace[]> {
	const params = new URLSearchParams({ format: "jsonv2", lat: String(spot.lat), lon: String(spot.lng), zoom: "18", addressdetails: "1", extratags: "1", namedetails: "1" });
	const res = await requestUrl({
		url: `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
		headers: { "User-Agent": OSM_AGENT, "Accept-Language": moment.locale() || "en" },
	});
	return fromLookup(parseResults([res.json]), spot);
}

/**
 * Follows a short link to the place: from the address it leads to, or the page there. Asked once as is, then as a
 * desktop browser, since Google sends different pages to different apps.
 */
async function follow(url: string): Promise<{ name: string; address: string; at: LatLng | null }> {
	const tries: Record<string, string>[] = [
		{},
		{
			"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
			"Accept-Language": "en-US,en;q=0.9",
		},
	];
	let best: { name: string; address: string; at: LatLng | null } = { name: "", address: "", at: null };
	for (const headers of tries) {
		let next = url;
		for (let hop = 0; hop < 4; hop++) {
			try {
				const res = await requestUrl({ url: next, headers, throw: false });
				const location = res.headers?.location ?? res.headers?.Location;
				if (res.status >= 300 && res.status < 400 && location) {
					const target = new URL(location, next).toString();
					const fromUrl = readMapsUrl(target);
					if (fromUrl.name) return fromUrl;
					next = target;
					continue;
				}
				const found = readMapsPage(res.text ?? "");
				if (found.name) return found;
				best = { ...best, at: best.at ?? found.at };
			} catch {
				// Try the next way.
			}
			break;
		}
	}
	return best;
}

export function placeFinder(app: App, ownKey: string, osmAllowed: boolean): PlaceFinder | null {
	const key = foursquareKey(app, ownKey);
	if (!key && !osmAllowed) return null;
	const search = (query: string, near: LatLng | null, nearText = "") =>
		key ? foursquare(key, { near, query, limit: 10, nearText }) : osmSearch([query, nearText].filter(Boolean).join(", "), near);
	return {
		source: key ? "foursquare" : "openstreetmap",
		async find(text, near, area = "") {
			let shared = parseShared(text);
			if (shared.url && isShortLink(shared.url) && !(shared.name && shared.at)) {
				const page = await follow(shared.url);
				shared = { ...shared, name: shared.name || page.name, address: shared.address || page.address, at: shared.at ?? page.at };
			}
			let places: FoundPlace[] = [];
			if (shared.name) {
				const where = shared.at ?? (shared.address ? null : near);
				places = await search(shared.name, where, where ? "" : shared.address || area);
			}
			else if (shared.at) places = key ? await foursquare(key, { near: shared.at, radius: 100, limit: 8 }) : await osmAt(shared.at);
			return { shared, places: rankFound(places, shared) };
		},
		at: spot => (key ? foursquare(key, { near: spot, radius: 120, limit: 8 }) : osmAt(spot)),
		search: (query, near) => search(query, near),
	};
}
