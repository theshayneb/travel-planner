// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import "./harness/obsidian";
import { TFile } from "obsidian";
import { Planner, PlannerHost } from "../src/planner";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { TripVault } from "../src/vault";

const spots: { lat: number; lng: number }[] = [];
vi.mock("../src/place-service", () => ({
	placeFinder: () => ({
		source: "foursquare",
		find: async () => ({ shared: { url: null, name: "", address: "", at: null }, places: [] }),
		at: async (spot: { lat: number; lng: number }) => {
			spots.push(spot);
			return [{ name: "Carillon Park", category: "outdoors", type: "Park", address: "Lake George Ave", lat: spot.lat, lng: spot.lng, distance: 20 }];
		},
		search: async () => [],
	}),
}));

const flush = () => new Promise(r => setTimeout(r, 0));

async function drawMap() {
	const file = Object.assign(new TFile(), { path: "Trips/T.md", basename: "T" });
	const vault = {
		read: async () => ({ version: 1, items: [{ id: "i", source: "inline", kind: "place", category: "sight", name: "Fort", coords: "43.84, -73.38" }] }),
		linkedNotes: () => [],
		noteDetails: () => null,
		frontmatter: () => ({ tags: ["travel"] }),
		outfitNotes: () => [],
		noteMatches: () => [],
	} as unknown as TripVault;
	const host = {
		app: { vault: { getFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async () => {} }) } },
		vault,
		getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false }),
		weather: {},
		tabMemory: new Map(),
	} as unknown as PlannerHost;
	const el = document.body.createDiv();
	const planner = new Planner(host, el, file, { tabs: ["confirmed"], header: false, map: true });
	planner.load();
	await planner.render();
	const canvas = el.querySelector<HTMLElement>(".htp-map-canvas");
	if (!canvas) throw new Error("no map");
	return { el, canvas };
}

describe("tapping the trip map", () => {
	it("lists the places at the tapped spot, and picking one opens Add activity filled in", async () => {
		const { el, canvas } = await drawMap();
		canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 320, clientY: 160 }));
		await flush();
		// The middle of the map is the fort (the only place), so that's where was tapped.
		expect(spots[0].lat).toBeCloseTo(43.84, 4);
		expect(spots[0].lng).toBeCloseTo(-73.38, 4);
		expect(el.querySelector(".htp-map-tap")).not.toBeNull();
		const rows = [...el.querySelectorAll(".htp-map-sheet .htp-place-row")].map(r => r.textContent?.replace(/\?/g, ""));
		expect(rows[0]).toContain("Carillon Park");
		expect(rows[1]).toContain("Just this spot");
		(el.querySelector(".htp-map-sheet .htp-place-row") as HTMLElement).click();
		expect(document.querySelector(".modal-title")?.textContent).toBe("Add Carillon Park");
		document.querySelector(".modal-container")?.remove();
		// Close puts the map back.
		(el.querySelector(".htp-map-sheet-close") as HTMLElement).click();
		expect(el.querySelector(".htp-map-sheet .htp-place-row")).toBeNull();
		expect(el.querySelector(".htp-map-tap")).toBeNull();
	});

	it("doesn't treat the end of a drag as a tap", async () => {
		spots.length = 0;
		const { el, canvas } = await drawMap();
		canvas.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100 }));
		canvas.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 160, clientY: 120 }));
		canvas.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 160, clientY: 120 }));
		canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 160, clientY: 120 }));
		await flush();
		expect(spots).toHaveLength(0);
		expect(el.querySelector(".htp-map-sheet .htp-place-row")).toBeNull();
	});
});
