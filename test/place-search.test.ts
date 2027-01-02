// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { App } from "obsidian";
import "./harness/obsidian";
import { ActivityModal, SubmitExtra } from "../src/modals/activity";
import { TravelItem } from "../src/model";
import {
	formatDistance, fromFoursquare, fromLookup, guessCategory, parseShared, rankFound, readMapsPage, readMapsUrl, sameName,
} from "../src/place-search";
import { PlaceFinder } from "../src/place-service";
import { pointAt, project } from "../src/trip-map";

describe("reading what Google Maps shares", () => {
	it("reads Android's Share text: name, address and the short link", () => {
		const s = parseShared("Carillon Park\nLake George Ave, Ticonderoga, NY 12883\nhttps://maps.app.goo.gl/8kQx3abc");
		expect(s).toEqual({ url: "https://maps.app.goo.gl/8kQx3abc", name: "Carillon Park", address: "Lake George Ave, Ticonderoga, NY 12883", at: null });
	});

	it("reads a full link's place pin before where the map was centred", () => {
		const r = readMapsUrl("https://www.google.com/maps/place/Fort+Ticonderoga,+102+Fort+Ti+Rd,+Ticonderoga,+NY/@43.84,-73.39,15z/data=!3d43.8418!4d-73.3876");
		expect(r.name).toBe("Fort Ticonderoga");
		expect(r.address).toBe("102 Fort Ti Rd, Ticonderoga, NY");
		expect(r.at).toEqual({ lat: 43.8418, lng: -73.3876 });
	});

	it("reads the page a short link leads to", () => {
		const html = `<meta property="og:title" content="Stewart&#39;s Shops · 119 Montcalm St, Ticonderoga">`;
		expect(readMapsPage(html)).toEqual({ name: "Stewart's Shops", address: "119 Montcalm St, Ticonderoga", at: null });
	});

	it("treats plain typing as a name to search", () => {
		expect(parseShared("ice cream")).toEqual({ url: null, name: "ice cream", address: "", at: null });
	});
});

describe("found places", () => {
	it("turns Foursquare results into places with the planner's categories", () => {
		const places = fromFoursquare({
			results: [
				{ name: "Burleigh's", latitude: 43.85, longitude: -73.42, distance: 420, categories: [{ name: "American Restaurant" }], location: { formatted_address: "121 Montcalm St, Ticonderoga, NY" } },
				{ name: "Heritage Museum", latitude: 43.849, longitude: -73.423, categories: [{ name: "History Museum" }], location: { address: "Tower Ave", locality: "Ticonderoga", region: "NY" } },
				{ name: "No spot" },
			],
		});
		expect(places.map(p => [p.name, p.category, p.address, p.distance])).toEqual([
			["Burleigh's", "food", "121 Montcalm St, Ticonderoga, NY", 420],
			["Heritage Museum", "museum", "Tower Ave, Ticonderoga, NY", undefined],
		]);
	});

	it("guesses categories from the type", () => {
		expect(["Pizzeria", "State Park", "Hotel", "Gift Shop", "Theater", "Historic Site", "Bowling Alley", "Dentist"].map(guessCategory))
			.toEqual(["food", "outdoors", "accomodations", "shopping", "show", "sight", "activity", "place"]);
	});

	it("uses OpenStreetMap results too, with distances", () => {
		const [p] = fromLookup([{ name: "Carillon Park", type: "park", coords: "43.8489, -73.4237", address: "Lake George Ave" }], { lat: 43.85, lng: -73.42 });
		expect(p.category).toBe("outdoors");
		expect(p.type).toBe("Park");
		expect(p.distance).toBeGreaterThan(200);
		expect(p.distance).toBeLessThan(400);
	});

	it("puts the shared place first", () => {
		const a = { name: "Carillon Diner", category: "food", type: "Diner", address: "5 Main St", lat: 43.9, lng: -73.4 };
		const b = { name: "Carillon Park", category: "outdoors", type: "Park", address: "Lake George Ave", lat: 43.8489, lng: -73.4237 };
		expect(rankFound([a, b], { name: "Carillon Park", address: "", at: { lat: 43.849, lng: -73.4237 } })[0]).toBe(b);
		expect(sameName("Stewart’s Shops", "stewarts shops")).toBe(false);
		expect(sameName("Café Rustica", "cafe rustica")).toBe(true);
	});

	it("shows distances in miles or km", () => {
		expect(formatDistance(480, true)).toBe("0.3 mi");
		expect(formatDistance(60, false)).toBe("60 m");
		expect(formatDistance(2500, false)).toBe("2.5 km");
	});

	it("finds the map point under a tap", () => {
		const view = { zoom: 14, ...project(43.8489, -73.4237, 14) };
		const [lat, lng] = pointAt(view, 320, 160, 640, 320);
		expect(lat).toBeCloseTo(43.8489, 6);
		expect(lng).toBeCloseTo(-73.4237, 6);
	});
});

describe("Add activity: find a place", () => {
	const park = { name: "Carillon Park", category: "outdoors", type: "Park", address: "Lake George Ave, Ticonderoga", lat: 43.8489, lng: -73.4237, website: "https://ticonderogany.gov", distance: 480 };
	const finder = (): PlaceFinder & { asked: string[] } => {
		const asked: string[] = [];
		return {
			asked,
			source: "foursquare",
			find: async text => {
				asked.push(text);
				return { shared: parseShared(text), places: [park, { ...park, name: "Falls of Carillon", category: "sight" }] };
			},
			at: async () => [],
			search: async () => [],
		};
	};
	const open = (over: Partial<ConstructorParameters<typeof ActivityModal>[1]> = {}) => {
		const saved: [TravelItem, SubmitExtra | undefined][] = [];
		const modal = new ActivityModal({} as App, {
			tripDays: ["2027-05-28", "2027-05-29"],
			findPlace: finder(),
			noteFolder: "Travel/Places",
			onSubmit: async (item, extra) => void saved.push([item, extra]),
			...over,
		});
		modal.open();
		return { el: modal.contentEl, title: () => modal.titleEl.textContent, saved };
	};
	const flush = () => new Promise(r => setTimeout(r, 0));
	const button = (el: HTMLElement, text: string) => [...el.querySelectorAll("button")].find(b => b.textContent?.replace("?", "").trim() === text) as HTMLButtonElement;

	it("finds what was pasted, fills the form from the pick, and saves it as a new note", async () => {
		const { el, title, saved } = open();
		const box = el.querySelector<HTMLTextAreaElement>(".htp-find-box");
		if (!box) throw new Error("no find box");
		box.value = "Carillon Park\nhttps://maps.app.goo.gl/x";
		box.dispatchEvent(new Event("input"));
		button(el, "Find").click();
		await flush();
		const rows = [...el.querySelectorAll(".htp-place-row")];
		expect(rows.map(r => r.getAttribute("aria-label"))).toEqual(["Carillon Park", "Falls of Carillon"]);
		expect(rows[0].classList.contains("is-best")).toBe(true);
		expect(rows[0].querySelector(".htp-place-distance")?.textContent).toBe("0.3 mi");
		// Reviews opens the place in Google Maps and doesn't pick it.
		const opened: string[] = [];
		const realOpen = window.open;
		window.open = ((url: string) => void opened.push(url)) as unknown as typeof window.open;
		(rows[0].querySelector(".htp-place-reviews") as HTMLElement).click();
		window.open = realOpen;
		expect(opened).toEqual(["https://www.google.com/maps/search/?api=1&query=Carillon%20Park%2C%20Lake%20George%20Ave%2C%20Ticonderoga"]);
		expect(title()).toBe("Add activity");
		(rows[0] as HTMLElement).click();
		expect(title()).toBe("Add Carillon Park");
		expect(el.querySelector(".htp-picked")?.textContent).toContain("New note in Travel/Places, linked to this trip");
		const tinted = [...el.querySelectorAll("input.htp-filled")].map(i => (i as HTMLInputElement).value);
		expect(tinted).toEqual(["Lake George Ave, Ticonderoga", "43.848900, -73.423700", "https://ticonderogany.gov"]);
		expect(el.querySelector(".htp-chip-btn.is-active")?.textContent).toContain("Outdoors");
		button(el, "Save").click();
		await flush();
		expect(saved).toHaveLength(1);
		const [item, extra] = saved[0];
		expect(item).toMatchObject({ source: "inline", name: "Carillon Park", category: "outdoors", coords: "43.848900, -73.423700", address: "Lake George Ave, Ticonderoga" });
		expect(item.date).toBeUndefined(); // no date: Ideas
		expect(extra).toEqual({ asNote: true });
	});

	it("links the note you already have and fills in only what it's missing", async () => {
		const { el, title, saved } = open({
			matchNote: () => ({ path: "Travel/Places/Carillon Park.md", name: "Carillon Park", kind: "place", category: "outdoors", folder: "Travel/Places" }),
		});
		const box = el.querySelector<HTMLTextAreaElement>(".htp-find-box");
		if (!box) throw new Error("no find box");
		box.value = "Carillon Park";
		box.dispatchEvent(new Event("input"));
		button(el, "Find").click();
		await flush();
		(el.querySelector(".htp-place-row") as HTMLElement).click();
		expect(title()).toBe("Add Carillon Park");
		expect(el.querySelector(".htp-picked")?.textContent).toContain("Your existing note");
		button(el, "Save").click();
		await flush();
		const [item, extra] = saved[0];
		expect(item).toMatchObject({ source: "note", path: "Travel/Places/Carillon Park.md" });
		expect(extra?.fill).toMatchObject({ address: "Lake George Ave, Ticonderoga", coords: "43.848900, -73.423700", website: "https://ticonderogany.gov" });
	});

	it("still lets you type it in yourself", () => {
		const { el, title } = open();
		button(el, "Type it in myself").click();
		expect(title()).toBe("Add activity");
		expect(el.querySelector(".htp-name-input")).not.toBeNull();
	});

	it("starts from a spot tapped on the map, asking for its name", () => {
		const { el, title } = open({ place: { name: "", category: "place", type: "Spot", address: "", lat: 43.85, lng: -73.42 } });
		expect(title()).toBe("Add this spot");
		expect(el.querySelector(".htp-find-box")).toBeNull();
		expect([...el.querySelectorAll("input.htp-filled")].map(i => (i as HTMLInputElement).value)).toEqual(["43.850000, -73.420000"]);
	});
});
