/**
 * Finding a place to add to a trip: reading what Google Maps shares (adapted from Better Calendars' "Save a place from
 * a Google Maps link"), Foursquare and OpenStreetMap results, and which category each one is. Pure, so it's tested in
 * Node; the requests themselves live in place-service.ts.
 */
import { LookupResult } from "./lookup";

export interface LatLng {
	lat: number;
	lng: number;
}

/** A place found by a search, ready to fill in the add form. */
export interface FoundPlace {
	name: string;
	/** The planner's category id (food, sight, …). */
	category: string;
	/** What the source calls it, e.g. "Pizzeria", "museum". */
	type: string;
	address: string;
	lat: number;
	lng: number;
	website?: string;
	phone?: string;
	hours?: string;
	cuisine?: string;
	/** Metres from where was searched, when known. */
	distance?: number;
}

export interface SharedPlace {
	/** The Google Maps link, as shared. */
	url: string | null;
	name: string;
	address: string;
	at: LatLng | null;
}

const URL_RE = /https?:\/\/[^\s<>"]+/i;

/** Whether `url` is a Google Maps link (full or short). */
export function isMapsLink(url: string): boolean {
	return /^https?:\/\/(?:(?:www\.|maps\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(url);
}

/** A short link (maps.app.goo.gl/…, goo.gl/maps/…), which has to be followed to learn anything. */
export function isShortLink(url: string): boolean {
	return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(url);
}

function plusDecode(s: string): string {
	try {
		return decodeURIComponent(s.replace(/\+/g, " ")).trim();
	} catch {
		return s.replace(/\+/g, " ").trim();
	}
}

/** The name, address and coordinates a full Google Maps link holds. */
export function readMapsUrl(url: string): { name: string; address: string; at: LatLng | null } {
	let name = "";
	let address = "";
	const place = /\/maps\/place\/([^/@?]+)/.exec(url);
	if (place) {
		const parts = plusDecode(place[1]).split(",").map(p => p.trim());
		name = parts[0] ?? "";
		address = parts.slice(1).join(", ");
	}
	let at: LatLng | null = null;
	// The place's own pin (!3d lat !4d lng) beats where the map was centred (@lat,lng).
	const ll = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url) ?? /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url);
	if (ll) at = { lat: Number(ll[1]), lng: Number(ll[2]) };
	if (!name) {
		const q = /[?&](?:q|query)=([^&]+)/.exec(url);
		if (q) {
			const text = plusDecode(q[1]);
			const coords = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(text);
			if (coords) at = at ?? { lat: Number(coords[1]), lng: Number(coords[2]) };
			else {
				const parts = text.split(",").map(p => p.trim());
				name = parts[0] ?? "";
				address = parts.slice(1).join(", ");
			}
		}
	}
	return { name, address, at };
}

/** What was pasted: a link alone, Google Maps' shared text ("Name\nAddress\nlink"), or just a name to search for. */
export function parseShared(text: string): SharedPlace {
	const url = URL_RE.exec(text)?.[0]?.replace(/[).,]+$/, "") ?? null;
	const rest = text
		.replace(URL_RE, "\n")
		.split(/\r?\n/)
		.map(l => l.trim())
		.filter(Boolean);
	const fromUrl = url && !isShortLink(url) ? readMapsUrl(url) : { name: "", address: "", at: null };
	return {
		url,
		name: rest[0] ?? fromUrl.name,
		address: rest.slice(1).join(", ") || fromUrl.address,
		at: fromUrl.at,
	};
}

/** HTML text with its character references made plain ("Joe&#39;s" → "Joe's"). */
function unescapeHtml(s: string): string {
	return s
		.replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");
}

/** The page's text with the ways scripts and links hide "/" and ":" undone, so a place link can be found in it. */
function unhidden(html: string): string {
	return html
		.replace(/\\\//g, "/")
		.replace(/\\u0026/gi, "&")
		.replace(/\\u003d/gi, "=")
		.replace(/%3A/gi, ":")
		.replace(/%2F/gi, "/")
		.replace(/%2B/gi, "+")
		.replace(/%40/g, "@")
		.replace(/%2C/gi, ",");
}

function metaContent(html: string, names: string[]): string {
	for (const n of names) {
		const esc = n.replace(/[.:]/g, c => `\\${c}`);
		const a = new RegExp(`<meta[^>]+(?:property|itemprop|name)=["']${esc}["'][^>]*content=["']([^"']+)["']`, "i").exec(html);
		const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|itemprop|name)=["']${esc}["']`, "i").exec(html);
		const v = a?.[1] ?? b?.[1];
		if (v) return unescapeHtml(v).trim();
	}
	return "";
}

/**
 * What the page a short link leads to says: the full place link Google puts in it (also inside scripts, or a consent
 * page's "continue" address), else its title ("Name · Address"), and where it is.
 */
export function readMapsPage(html: string): { name: string; address: string; at: LatLng | null } {
	const text = unhidden(html);
	let at: LatLng | null = null;
	for (const m of text.matchAll(/https:\/\/(?:www\.)?google\.[a-z.]+\/maps\/place\/[^"\s<>\\]+/gi)) {
		const r = readMapsUrl(unescapeHtml(m[0]));
		if (r.name && !/^google maps$/i.test(r.name)) return r;
		at = at ?? r.at;
	}
	const centre = /[?&](?:amp;)?center=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i.exec(text);
	if (!at && centre) at = { lat: Number(centre[1]), lng: Number(centre[2]) };
	let title = metaContent(html, ["og:title", "name", "twitter:title"]);
	if (!title) title = unescapeHtml(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "").trim();
	title = title.replace(/\s+[-–·]\s+Google Maps$/i, "").trim();
	if (title && !/^google maps$/i.test(title) && !/^before you continue/i.test(title)) {
		const [name, ...address] = title.split(/\s+·\s+/);
		const desc = address.length ? "" : metaContent(html, ["og:description", "description"]);
		return { name: (name ?? "").trim(), address: address.join(", ").trim() || (/\d/.test(desc) ? desc : ""), at };
	}
	return { name: "", address: "", at };
}

export function distanceMetres(a: LatLng, b: LatLng): number {
	const rad = (d: number) => (d * Math.PI) / 180;
	const dLat = rad(b.lat - a.lat);
	const dLng = rad(b.lng - a.lng);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
	return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "0.3 mi" / "60 m"-style distance for a result. */
export function formatDistance(metres: number, miles: boolean): string {
	if (miles) {
		const mi = metres / 1609.344;
		return mi < 0.1 ? `${Math.round(metres * 3.28084 / 10) * 10} ft` : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
	}
	return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`;
}

function plain(s: string): string {
	return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Whether two names are the same place's name, ignoring case, accents and punctuation. */
export function sameName(a: string, b: string): boolean {
	return !!plain(a) && plain(a) === plain(b);
}

/** Results with the one most like the shared place first (same name, street number, spot). */
export function rankFound(places: FoundPlace[], shared: Pick<SharedPlace, "name" | "address" | "at">): FoundPlace[] {
	const name = plain(shared.name);
	const number = /^\s*([\d-]+)\s/.exec(shared.address)?.[1];
	const score = (p: FoundPlace) => {
		let s = 0;
		const n = plain(p.name);
		if (name && n === name) s += 3;
		else if (name && n && (n.includes(name) || name.includes(n))) s += 1;
		if (number && p.address.trim().startsWith(`${number} `)) s += 2;
		if (shared.at && distanceMetres(shared.at, p) < 150) s += 2;
		return s;
	};
	return places
		.map((p, i) => ({ p, i, s: score(p) }))
		.sort((a, b) => b.s - a.s || a.i - b.i)
		.map(x => x.p);
}

/** Which of the planner's categories a Foursquare or OpenStreetMap type belongs to. */
const CATEGORY_WORDS: [string, RegExp][] = [
	["museum", /museum|gallery|planetarium|aquarium|historic house/i],
	["accomodations", /hotel|motel|inn\b|hostel|resort|lodg|bed and breakfast|b&b|guest ?house|airport|airline|train station|bus station|car rental|vacation rental|campground/i],
	["food", /restaurant|food|caf[eé]|coffee|bakery|bar\b|pub\b|brewery|winery|diner|pizz|sushi|steak|burger|ice cream|dessert|tea room|deli|bistro|grill|tavern|taco|bbq|noodle|ramen|donut|juice|fast_food|biergarten/i],
	["outdoors", /park|trail|beach|lake|garden|forest|mountain|hik|nature|scenic|lookout|waterfall|falls|river|campsite|picnic|playground|zoo|peak|reserve|viewpoint/i],
	["shopping", /shop|store|mall|market|boutique|outlet|bookstore|supermarket|retail/i],
	["show", /theat|concert|music venue|comedy|opera|cinema|movie|performing arts/i],
	["tour", /tour/i],
	["activity", /amusement|arcade|bowling|golf|escape room|casino|spa\b|sports|stadium|arena|water park|theme park|gym|climbing|kart|mini golf|skating|ski/i],
	["sight", /monument|landmark|memorial|historic|castle|fort\b|church|cathedral|temple|tower|bridge|plaza|square|attraction|statue|ruins|lighthouse|sight|viewpoint|tourism|artwork/i],
];

export function guessCategory(type: string): string {
	for (const [id, re] of CATEGORY_WORDS) if (re.test(type)) return id;
	return "place";
}

/** Foursquare's Places API answer, the fields used. */
interface RawFsq {
	name?: string;
	latitude?: number;
	longitude?: number;
	distance?: number;
	website?: string;
	tel?: string;
	location?: { address?: string; formatted_address?: string; locality?: string; region?: string; postcode?: string };
	categories?: { name?: string }[];
}

export function fromFoursquare(json: unknown): FoundPlace[] {
	const results = (json as { results?: RawFsq[] } | null)?.results;
	if (!Array.isArray(results)) return [];
	const out: FoundPlace[] = [];
	for (const r of results) {
		if (!r?.name || typeof r.latitude !== "number" || typeof r.longitude !== "number") continue;
		const loc = r.location ?? {};
		const address =
			loc.formatted_address ||
			[loc.address, loc.locality, [loc.region, loc.postcode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
		const types = (r.categories ?? []).map(c => c.name ?? "").filter(Boolean);
		const type = types[0] ?? "Place";
		out.push({
			name: r.name,
			category: guessCategory(types.join(" ")),
			type,
			address,
			lat: r.latitude,
			lng: r.longitude,
			website: r.website || undefined,
			phone: r.tel || undefined,
			distance: typeof r.distance === "number" ? r.distance : undefined,
		});
	}
	return out;
}

/** OpenStreetMap look-up results as found places (the ones with coordinates). */
export function fromLookup(results: LookupResult[], near: LatLng | null): FoundPlace[] {
	const out: FoundPlace[] = [];
	for (const r of results) {
		const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(r.coords ?? "");
		if (!m) continue;
		const at = { lat: Number(m[1]), lng: Number(m[2]) };
		out.push({
			name: r.name,
			category: guessCategory(r.type),
			type: r.type.replace(/^\w/, c => c.toUpperCase()),
			address: r.address ?? "",
			...at,
			website: r.website,
			phone: r.phone,
			hours: r.hours,
			cuisine: r.cuisine,
			distance: near ? distanceMetres(near, at) : undefined,
		});
	}
	return out;
}

/** "43.848900, -73.423700" for the Geolink property. */
export function geolink(p: LatLng): string {
	return `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
}

/** The place in Google Maps, searched by name and address, to see its stars and reviews there. */
export function reviewsUrl(p: Pick<FoundPlace, "name" | "address">): string {
	const q = [p.name, p.address].filter(x => x.trim()).join(", ");
	return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
