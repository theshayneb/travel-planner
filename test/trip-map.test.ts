// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { TFile } from "obsidian";
import { localDate } from "../src/itinerary";
import { DisplayItem, TravelData } from "../src/model";
import { Planner, PlannerHost } from "../src/planner";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { parseBlock } from "../src/tabs";
import { DEFAULT_TILES, detailFor, layoutMap, project, tileUrl } from "../src/trip-map";
import { TripVault } from "../src/vault";

// Ticonderoga, NY and nearby places, as in the vault.
const FORT: [number, number] = [43.84826383051305, -73.42407401578532];
const LAKE_GEORGE: [number, number] = [43.4262, -73.7123];
const opts = { width: 640, height: 320, padding: 28 };

describe("fitting the trip's places on the map", () => {
	it("zooms in on a single place and centres it", () => {
		const map = layoutMap([FORT], opts);
		expect(map?.zoom).toBe(15);
		expect(map?.points[0].left).toBeCloseTo(50, 5);
		expect(map?.points[0].top).toBeCloseTo(50, 5);
	});

	it("zooms out just enough to keep every place inside the padding", () => {
		const map = layoutMap([FORT, LAKE_GEORGE], opts);
		expect(map).not.toBeNull();
		for (const p of map?.points ?? []) {
			expect(p.left).toBeGreaterThanOrEqual((28 / 640) * 100 - 1e-9);
			expect(p.left).toBeLessThanOrEqual(100 - (28 / 640) * 100 + 1e-9);
			expect(p.top).toBeGreaterThanOrEqual((28 / 320) * 100 - 1e-9);
			expect(p.top).toBeLessThanOrEqual(100 - (28 / 320) * 100 + 1e-9);
		}
		// One more zoom level would not fit.
		const z = (map?.zoom ?? 0) + 1;
		const a = project(...FORT, z);
		const b = project(...LAKE_GEORGE, z);
		expect(Math.abs(a.x - b.x) > 640 - 56 || Math.abs(a.y - b.y) > 320 - 56).toBe(true);
	});

	it("covers the whole canvas with tiles", () => {
		const map = layoutMap([FORT, LAKE_GEORGE], opts);
		const tiles = map?.tiles ?? [];
		expect(Math.min(...tiles.map(t => t.left))).toBeLessThanOrEqual(0);
		expect(Math.min(...tiles.map(t => t.top))).toBeLessThanOrEqual(0);
		expect(Math.max(...tiles.map(t => t.left + t.width))).toBeGreaterThanOrEqual(100);
		expect(Math.max(...tiles.map(t => t.top + t.height))).toBeGreaterThanOrEqual(100);
		expect(tiles[0].url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
	});

	it("fetches more detailed tiles when the map is shown bigger than its canvas, so it isn't blurry", () => {
		expect(detailFor(640, 1, 640)).toBe(0);
		expect(detailFor(380, 3, 640)).toBe(1); // a phone: 380 px wide at 3× density
		expect(detailFor(900, 2, 640)).toBe(2); // a wide desktop pane on a high-density screen
		expect(detailFor(5000, 3, 640)).toBe(2); // never more than two levels deeper
		const plain = layoutMap([FORT, LAKE_GEORGE], opts);
		const sharp = layoutMap([FORT, LAKE_GEORGE], { ...opts, detail: 2 });
		expect(sharp?.zoom).toBe(plain?.zoom); // same view…
		expect(sharp?.points).toEqual(plain?.points);
		expect(sharp?.tiles[0].url).toContain(`/${(plain?.zoom ?? 0) + 2}/`); // …from tiles two levels deeper
		expect(sharp?.tiles[0].width).toBeCloseTo((plain?.tiles[0].width ?? 0) / 4, 9);
		const tiles = sharp?.tiles ?? [];
		expect(Math.max(...tiles.map(t => t.left + t.width))).toBeGreaterThanOrEqual(100);
		expect(Math.max(...tiles.map(t => t.top + t.height))).toBeGreaterThanOrEqual(100);
	});

	it("uses OpenStreetMap without a key by default, or another provider's address", () => {
		expect(tileUrl(DEFAULT_TILES, 1, 2, 3)).toBe("https://tile.openstreetmap.org/3/1/2.png");
		expect(tileUrl("https://{s}.example.org/{z}/{x}/{y}.png?k=1", 1, 2, 3)).toBe("https://a.example.org/3/1/2.png?k=1");
		expect(layoutMap([FORT], { ...opts, tiles: "https://maps.example/{z}/{x}/{y}" })?.tiles[0].url).toMatch(/^https:\/\/maps\.example\/15\//);
		expect(layoutMap([], opts)).toBeNull();
	});
});

describe("the map block", () => {
	afterEach(() => document.body.empty());

	it("is turned on with the word map", () => {
		expect(parseBlock("map")).toMatchObject({ map: true, full: false });
		expect(parseBlock("trip: next\nmap")).toMatchObject({ map: true, trip: "next" });
		expect(parseBlock("confirmed").map).toBe(false);
	});

	it("shows a marker for each place with coordinates, and opens its note when tapped", async () => {
		const today = localDate(new Date());
		const file = (path: string): TFile => Object.assign(new TFile(), { path, basename: path.replace(/^.*\//, "").replace(/\.md$/, "") });
		const place = (name: string, coords: string | undefined, date?: string): DisplayItem =>
			({ id: `legacy:${name}#${date ?? ""}`, origin: "legacy", source: "note", path: `Places/${name}.md`, kind: "place", category: "sight", name, coords, date });
		const data: TravelData = { version: 1, items: [{ id: "i", source: "inline", kind: "place", category: "food", name: "Lunch", coords: "43.85, -73.43", date: today }] };
		const opened: string[] = [];
		const vault = {
			read: async () => data,
			linkedNotes: () => [
				place("Star Trek Tour", "43.84826383051305, -73.42407401578532", today),
				place("Star Trek Tour", "43.84826383051305, -73.42407401578532", "2027-05-30"),
				place("Fort Ticonderoga", "43.8417, -73.3876"),
				place("No coordinates", undefined),
			],
			noteDetails: () => null,
			frontmatter: () => ({ Date: today, End_Date: today, tags: ["travel"] }),
			outfitNotes: () => [],
		} as unknown as TripVault;
		const host: PlannerHost = {
			app: { vault: { getFileByPath: (p: string) => file(p) }, workspace: { getLeaf: () => ({ openFile: async (f: TFile) => void opened.push(f.path) }) } } as unknown as PlannerHost["app"],
			vault,
			getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false }),
			weather: {} as PlannerHost["weather"],
			tabMemory: new Map(),
		};
		const el = document.body.createDiv();
		const planner = new Planner(host, el, file("Trips/Ticonderoga Trip (2027-05-28).md"), { tabs: ["confirmed"], header: false, map: true });
		planner.load();
		await planner.render();
		const markers = [...el.querySelectorAll<HTMLButtonElement>(".htp-map-marker")];
		expect(markers.map(m => m.getAttribute("aria-label"))).toEqual(["Lunch", "Star Trek Tour", "Fort Ticonderoga"]);
		// Each marker carries its category's icon on its category's colour.
		expect(markers.every(m => m.childElementCount > 0)).toBe(true);
		expect(markers.map(m => [...m.classList].find(c => c.startsWith("htp-family-")))).toEqual(["htp-family-food", "htp-family-sight", "htp-family-sight"]);
		expect(el.querySelector(".htp-tabs")).toBeNull();
		markers[1].click();
		expect(opened).toEqual(["Places/Star Trek Tour.md"]);
	});

	it("darkens OpenStreetMap's light map in dark themes only", async () => {
		const file = (path: string): TFile => Object.assign(new TFile(), { path, basename: path.replace(/^.*\//, "") });
		const render = async () => {
			const vault = {
				read: async () => ({ version: 1, items: [{ id: "i", source: "inline", kind: "place", category: "sight", name: "Fort", coords: "43.84, -73.38" }] }),
				linkedNotes: () => [],
				noteDetails: () => null,
				frontmatter: () => ({ tags: ["travel"] }),
				outfitNotes: () => [],
			} as unknown as TripVault;
			const host = {
				app: { vault: { getFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async () => {} }) } },
				vault,
				getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false }),
				weather: {},
				tabMemory: new Map(),
			} as unknown as PlannerHost;
			const el = document.body.createDiv();
			const planner = new Planner(host, el, file("Trips/T.md"), { tabs: ["confirmed"], header: false, map: true });
			planner.load();
			await planner.render();
			return el.querySelector(".htp-map-canvas")?.classList.contains("htp-map--darken");
		};
		expect(await render()).toBe(false);
		document.body.addClass("theme-dark");
		expect(await render()).toBe(true);
		document.body.removeClass("theme-dark");
	});
});
