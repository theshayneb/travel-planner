// @vitest-environment jsdom
import "./stubs/dom";
import { describe, expect, it, vi } from "vitest";
import { settingsPage } from "./stubs/obsidian-settings";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { PlannerSettingTab } from "../src/settings-tab";

vi.mock("obsidian", () => import("./stubs/obsidian-settings"));

function setup() {
	const local = new Map<string, unknown>();
	const app = {
		loadLocalStorage: (key: string) => local.get(key) ?? null,
		saveLocalStorage: (key: string, value: unknown) => void local.set(key, value),
	};
	const saved: unknown[] = [];
	const plugin = { config: structuredClone(DEFAULT_SETTINGS), saveSettings: (patch: unknown) => { saved.push(patch); return Promise.resolve(); } };
	const tab = new PlannerSettingTab(app as never, plugin as never);
	document.body.replaceChildren(tab.containerEl);
	tab.display();
	return { tab, page: settingsPage(tab.containerEl, "htp"), saved };
}

describe("settings screen", () => {
	it("has every setting, each under its heading", () => {
		const rows = setup().page.rows();
		expect(rows).toEqual({
			Planner: ["Maps", "Look up places online"],
			Outfits: ["Outfit in each day", "Outfits tab"],
			"Outfits > More": ["Outfit tag", "Outfit icons", "Outfits embed", "Outfit dates property", "Make-up type property"],
			Weather: ["Weather", "Temperature"],
			Map: ["Foursquare key", "Map tiles"],
			"Weather > More": ["Trip location property"],
			"New notes": ["Folder for new notes", "Template"],
			"New notes > More": ["Menu property", "Opening hours property"],
			"Advanced > Recognising notes": ["Trip tag", "Not a trip if tagged", "Place tag", "Event tag", "Ignore notes tagged", "Ignore folders"],
			"Advanced > Property names": ["Start date and time", "End date and time", "Trip link", "Address", "Coordinates", "Website", "Phone", "Notes", "Image", "Rating", "Visits"],
		});
		// Every setting in the model has its row.
		const { props, ...others } = DEFAULT_SETTINGS;
		expect(Object.values(rows).flat()).toHaveLength(Object.keys(props).length + Object.keys(others).length);
	});

	it("folds every heading, remembers it, and opens or closes them all", () => {
		const { tab, page } = setup();
		expect(page.headings(false)).toEqual(["More", "More", "More", "Recognising notes", "Property names"]);
		page.expandAll();
		expect(page.headings(false)).toEqual([]);
		page.collapseAll();
		page.press("Weather");
		tab.display();
		expect(page.headings(true)).toEqual(["Weather"]);
	});

	it("saves only the setting you change", async () => {
		const { page, saved } = setup();
		await page.control("Menu property").use(" Food ");
		await page.control("Place tag").use("");
		await page.control("Outfits tab").use(false);
		await page.control("Temperature").use("celsius");
		await page.control("Address").use("Where");
		expect(saved).toEqual([{ props: { menu: "Food" } }, { placeTag: "place" }, { showOutfitsTab: false }, { weatherUnit: "celsius" }, { props: { address: "Where" } }]);
	});
});
