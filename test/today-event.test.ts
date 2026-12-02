// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { TFile } from "obsidian";
import { localDate } from "../src/itinerary";
import { DisplayItem, TravelData } from "../src/model";
import { Planner, PlannerHost } from "../src/planner";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { TripVault } from "../src/vault";

const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return localDate(d); };
const file = (path: string): TFile => Object.assign(new TFile(), { path, basename: path.replace(/^.*\//, "").replace(/\.md$/, "") });
const linked = (name: string, kind: "event" | "place", category: string, date: string): DisplayItem =>
	({ id: `legacy:${name}#${date}`, origin: "legacy", source: "note", path: `Notes/${name}.md`, kind, category, name, date, time: "12:00" });

describe("today's events are highlighted", () => {
	afterEach(() => document.body.empty());

	it("highlights only notes tagged event (and Show/Event activities) dated today", async () => {
		const data: TravelData = { version: 1, items: [
			{ id: "s", source: "inline", kind: "event", category: "show", name: "Show tonight", date: day(0), time: "20:00" },
			{ id: "f", source: "inline", kind: "place", category: "food", name: "Lunch today", date: day(0), time: "13:00" },
		] };
		const vault = {
			read: async () => data,
			linkedNotes: () => [
				linked("Havens Thanksgiving", "event", "holiday", day(0)),
				linked("Mystic Falls Park", "place", "sight", day(0)),
				linked("Lupe Thanksgiving", "event", "holiday", day(1)),
			],
			noteDetails: () => null,
			frontmatter: () => ({ Date: day(0), End_Date: day(2), tags: ["travel"] }),
			outfitNotes: () => [],
		} as unknown as TripVault;
		const host: PlannerHost = {
			app: { vault: { getFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async () => {} }) } } as unknown as PlannerHost["app"],
			vault,
			getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false, outfitsUnderDays: false }),
			weather: {} as PlannerHost["weather"],
			tabMemory: new Map(),
		};
		const el = document.body.createDiv();
		const planner = new Planner(host, el, file("Trips/Reno.md"), { tabs: ["confirmed"], header: false });
		planner.load();
		await planner.render();
		const highlighted = [...el.querySelectorAll(".htp-card--today-event .htp-name")].map(n => n.textContent);
		expect(highlighted.sort()).toEqual(["Havens Thanksgiving", "Show tonight"]);
		expect(el.querySelectorAll(".htp-card").length).toBe(5);
	});
});
