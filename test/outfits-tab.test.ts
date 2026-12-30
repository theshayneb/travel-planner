// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { TFile } from "obsidian";
import { localDate } from "../src/itinerary";
import { TravelData } from "../src/model";
import { Planner, PlannerHost } from "../src/planner";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { ALL_TABS } from "../src/tabs";
import { TripVault } from "../src/vault";

const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return localDate(d); };

async function draw(outfitsUnderDays: boolean, showOutfitsTab: boolean) {
	const data: TravelData = { version: 1, items: [
		{ id: "f", source: "inline", kind: "place", category: "food", name: "Lunch", date: day(1), time: "13:00" },
	] };
	const vault = {
		read: async () => data, linkedNotes: () => [], noteDetails: () => null, outfitNotes: () => [],
		frontmatter: () => ({ Date: day(0), End_Date: day(2), tags: ["travel"] }),
	} as unknown as TripVault;
	const host: PlannerHost = {
		app: { vault: { getFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async () => {} }) } } as unknown as PlannerHost["app"],
		vault,
		getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false, outfitsUnderDays, showOutfitsTab }),
		weather: {} as PlannerHost["weather"],
		tabMemory: new Map(),
	};
	const el = document.body.createDiv();
	const trip = Object.assign(new TFile(), { path: "Trips/Reno.md", basename: "Reno" });
	const planner = new Planner(host, el, trip, { tabs: ALL_TABS, header: false });
	planner.load();
	await planner.render();
	return {
		tab: !!el.querySelector('.htp-tab[data-tab="outfits"]'),
		// A coming day with no outfit offers to pick one.
		inDay: /pick/.test(el.querySelector(".htp-card")?.textContent ?? ""),
	};
}

describe("outfits in each day and in their own tab", () => {
	afterEach(() => document.body.empty());

	it("shows both unless you turn one off", async () => {
		expect(DEFAULT_SETTINGS).toMatchObject({ outfitsUnderDays: true, showOutfitsTab: true });
		expect(await draw(true, true)).toEqual({ inDay: true, tab: true });
		expect(await draw(true, false)).toEqual({ inDay: true, tab: false });
		expect(await draw(false, true)).toEqual({ inDay: false, tab: true });
		expect(await draw(false, false)).toEqual({ inDay: false, tab: false });
	});
});
