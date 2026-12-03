// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { Menu, TFile } from "obsidian";
import { localDate } from "../src/itinerary";
import { DisplayItem, TravelData } from "../src/model";
import { Planner, PlannerHost } from "../src/planner";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { TripVault } from "../src/vault";

type StubMenu = { items: { title: string; warning: boolean; click: () => void }[] };
const lastMenu = () => (Menu as unknown as { last: StubMenu | null }).last;
const today = localDate(new Date());
const file = (path: string): TFile => Object.assign(new TFile(), { path, basename: path.replace(/^.*\//, "").replace(/\.md$/, "") });

/** One inline activity and one linked note on the same day. */
async function renderPlanner(opened: string[]) {
	const data: TravelData = { version: 1, items: [{ id: "a", source: "inline", kind: "event", category: "event", name: "Women's Night Out", date: today, time: "18:00" }] };
	const linked: DisplayItem = { id: "legacy:x", origin: "legacy", source: "note", path: "Events/Teela & Girls Visit.md", kind: "event", category: "friends_family", name: "Teela & Girls Visit", date: today };
	const vault = {
		read: async () => data,
		linkedNotes: () => [linked],
		noteDetails: () => null,
		frontmatter: () => ({ Date: today, End_Date: today, tags: ["travel"] }),
		outfitNotes: () => [],
	} as unknown as TripVault;
	const host: PlannerHost = {
		app: {
			vault: { getFileByPath: (p: string) => file(p) },
			workspace: { getLeaf: () => ({ openFile: async (f: TFile) => void opened.push(f.path) }) },
		} as unknown as PlannerHost["app"],
		vault,
		getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false }),
		weather: {} as PlannerHost["weather"],
		tabMemory: new Map(),
	};
	const el = document.body.createDiv();
	const planner = new Planner(host, el, file("Trips/Vegas.md"), { tabs: ["confirmed"], header: false });
	planner.load();
	await planner.render();
	const card = (name: string) => [...el.querySelectorAll<HTMLElement>(".htp-card")].find(c => c.textContent?.includes(name));
	return { el, card };
}

describe("card actions in one ⋯ menu (phones)", () => {
	afterEach(() => document.body.empty());

	it("offers the same actions as the card's buttons, delete marked as destructive", async () => {
		const { card } = await renderPlanner([]);
		card("Women's Night Out")?.querySelector<HTMLButtonElement>(".htp-more")?.click();
		expect(lastMenu()?.items.map(i => i.title)).toEqual(["Edit", "Convert to note", "Delete"]);
		expect(lastMenu()?.items.map(i => i.warning)).toEqual([false, false, true]);
		const buttons = [...(card("Women's Night Out")?.querySelectorAll(".htp-tools button") ?? [])].map(b => b.getAttribute("aria-label"));
		expect(buttons).toEqual(["Edit", "Convert to note", "Delete"]);
	});

	it("opens a linked note from its menu or by tapping its name", async () => {
		const opened: string[] = [];
		const { card } = await renderPlanner(opened);
		const teela = card("Teela & Girls Visit");
		teela?.querySelector<HTMLButtonElement>(".htp-more")?.click();
		expect(lastMenu()?.items.map(i => i.title)).toEqual(["Open note", "Schedule another visit"]);
		lastMenu()?.items[0].click();
		teela?.querySelector<HTMLAnchorElement>("a.htp-name")?.click();
		expect(opened).toEqual(["Events/Teela & Girls Visit.md", "Events/Teela & Girls Visit.md"]);
	});

	it("keeps an inline activity's name as plain text, since it has no note", async () => {
		const { card } = await renderPlanner([]);
		expect(card("Women's Night Out")?.querySelector("a.htp-name")).toBeNull();
	});
});

describe("the trip header (embedded with full, or the full-screen view)", () => {
	afterEach(() => document.body.empty());

	it("opens the trip note from its name, without a separate button", async () => {
		const opened: string[] = [];
		const vault = {
			read: async () => ({ version: 1, items: [] }),
			linkedNotes: () => [],
			noteDetails: () => null,
			frontmatter: () => ({ Date: "2026-11-22", End_Date: "2026-12-05", tags: ["travel"] }),
			outfitNotes: () => [],
		} as unknown as TripVault;
		const host: PlannerHost = {
			app: { vault: { getFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async (f: TFile) => void opened.push(f.path) }) } } as unknown as PlannerHost["app"],
			vault,
			getSettings: () => ({ ...DEFAULT_SETTINGS, showWeather: false }),
			weather: {} as PlannerHost["weather"],
			tabMemory: new Map(),
		};
		const el = document.body.createDiv();
		const planner = new Planner(host, el, file("Travel/Visit Mom (2026-11-22).md"), { tabs: ["confirmed"], header: true, padded: false });
		planner.load();
		await planner.render();
		expect(el.querySelector(".htp-header h2")?.textContent).toBe("Visit Mom");
		expect([...el.querySelectorAll(".htp-header button")].map(b => b.textContent)).toEqual([]);
		el.querySelector<HTMLAnchorElement>("a.htp-title")?.click();
		expect(opened).toEqual(["Travel/Visit Mom (2026-11-22).md"]);
	});
});
