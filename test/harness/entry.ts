// Draws the planner with a sample trip (dates relative to today) for screenshots. See run.mjs.
import { TFile } from "obsidian";
import { localDate } from "../../src/itinerary";
import { DisplayItem, TravelData } from "../../src/model";
import { Planner, PlannerHost } from "../../src/planner";
import { DEFAULT_SETTINGS } from "../../src/settings-model";
import { TabId } from "../../src/tabs";
import { TripVault } from "../../src/vault";

const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return localDate(d); };
const photo = (a: string, b: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><defs><linearGradient id="g"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/></svg>`)}`;

const trip = new TFile("Travel/No Doubt in Las Vegas.md");
let data: TravelData = { version: 1, items: [
	{ id: "i1", source: "inline", kind: "event", category: "accomodations", name: "Sam's Town Hotel", date: day(0), endDate: day(3), address: "5111 Boulder Hwy, Las Vegas, NV", confirmation: "STH-48213" },
	{ id: "i2", source: "inline", kind: "place", category: "food", name: "Lotus of Siam", date: day(0), time: "18:00", address: "620 E Flamingo Rd, Las Vegas, NV", cuisine: "Northern Thai", reservation: "Table for 4 under Shayne", menu: "https://example.com/menu", website: "https://example.com" },
	{ id: "i3", source: "inline", kind: "event", category: "activity", name: "No Doubt at Sphere", date: day(0), time: "20:30", endTime: "23:00", address: "255 Sands Ave, Las Vegas, NV", tickets: "https://example.com/tickets", confirmation: "Sec 207 · Row K" },
	{ id: "i4", source: "inline", kind: "place", category: "museum", name: "The Neon Museum", date: day(1), time: "10:00", hours: "Daily 4pm–midnight", price: "$30 per person", address: "770 Las Vegas Blvd N" },
	{ id: "i5", source: "inline", kind: "place", category: "food", name: "Coffee somewhere near the hotel", date: day(1) },
	{ id: "i6", source: "inline", kind: "place", category: "food", name: "Pizza Rock", menu: "https://example.com/menu", address: "201 N 3rd St, Las Vegas" },
	{ id: "i7", source: "inline", kind: "place", category: "outdoors", name: "Seven Magic Mountains", coords: "35.8386, -115.2722", notes: "Go near sunset; 30 min drive south." },
	{ id: "i8", source: "inline", kind: "place", category: "tour", name: "Neon & Vintage Vegas walking tour", price: "$45", confirmation: "VT-2210" },
] };

const legacy: DisplayItem[] = [
	{ id: "legacy:a", origin: "legacy", source: "note", path: "Events/TPA to LAS.md", kind: "event", category: "accomodations", name: "TPA to LAS", date: day(-1), time: "08:30", endTime: "10:45", address: "Tampa International Airport", imageSrc: photo("#7aa7d9", "#c9dcf2") },
	{ id: "legacy:b", origin: "legacy", source: "note", path: "Places/Sam's Town Mystic Falls Park.md", kind: "event", category: "sight", name: "Sam's Town Mystic Falls Park", date: day(1), time: "20:00", coords: "36.112942652519465, -115.06228204571323", notes: "📅Monday - Thursday: 6pm, 8pm, 10pm\n📅Friday - Sunday: 4pm, 6pm, 8pm, 10pm", rating: "🩷", website: "https://samstownlv.boydgaming.com", imageSrc: photo("#2f8f6b", "#a6e3c9") },
	{ id: "legacy:c", origin: "legacy", source: "note", path: "Places/Downtown Container Park.md", kind: "place", category: "shopping", name: "Downtown Container Park", address: "707 E Fremont St" },
];

const vault = {
	read: async () => data,
	change: async (_t: TFile, fn: (d: TravelData) => TravelData) => { data = fn(data); },
	linkedNotes: () => legacy,
	noteDetails: (p: string) => legacy.find(l => l.path === p) ?? null,
	frontmatter: () => ({ Date: day(-1), End_Date: day(3), tags: ["travel"], Location: "Las Vegas, NV" }),
	outfitNotes: () => [
		{ path: "W/Travel day.md", name: "Travel day", fm: { tags: ["outfit"], Dates: [`[[${day(-1)}]]`] }, image: photo("#c9b8a6", "#8d7b6a") },
		{ path: "W/Concert night.md", name: "Concert night", fm: { tags: ["outfit"], Dates: [`[[${day(0)}]]`] }, image: photo("#3b3b58", "#8e7cc3") },
		{ path: "W/Pool day.md", name: "Pool day", fm: { tags: ["outfit"], Dates: [`[[${day(0)}]]`] } },
		{ path: "W/Red lip.md", name: "Red lip", fm: { tags: ["make-up"], Sub_Type: "lipstick", Dates: [`[[${day(0)}]]`] } },
		{ path: "W/Gold shadow.md", name: "Gold shadow", fm: { tags: ["make-up"], Sub_Type: "eyeshadow", Dates: [`[[${day(0)}]]`] } },
		{ path: "W/Heart locket.md", name: "Heart locket", fm: { tags: ["locket"], Dates: [`[[${day(0)}]]`] } },
		{ path: "W/Nails.md", name: "Chrome nails", fm: { tags: ["manicure"], Dates: [`[[${day(0)}]]`] } },
	],
	candidateNotes: () => [],
	noteMatches: () => [
		{ path: "Places/Sam's Town Mystic Falls Park.md", name: "Sam's Town Mystic Falls Park", kind: "place", category: "sight", folder: "Places" },
		{ path: "Places/Sam's Town Hotel.md", name: "Sam's Town Hotel", kind: "place", category: "accomodations", folder: "Places" },
		{ path: "Places/Samurai Sushi.md", name: "Samurai Sushi", kind: "place", category: "food", folder: "Places/Las Vegas" },
	],
} as unknown as TripVault;

const host: PlannerHost = {
	app: { workspace: { getLeaf: () => ({ openFile: async () => {} }) } } as unknown as PlannerHost["app"],
	vault,
	getSettings: () => DEFAULT_SETTINGS,
	weather: {
		cached: () => Object.fromEntries([[-1, 0, 74, 55, 0], [0, 1, 79, 58, 0], [1, 61, 66, 50, 70], [2, 3, 70, 52, 10], [3, 0, 75, 54, 0]]
			.map(([o, code, hi, lo, rain]) => [day(o), { code, hi, lo, rain }])),
		load: async () => null,
	} as unknown as PlannerHost["weather"],
	tabMemory: new Map(),
};

const params = new URLSearchParams(location.search);
const tab = (params.get("tab") ?? "confirmed") as TabId;
const root = document.getElementById("root") as HTMLElement;
const full = params.get("full") === "1";
const tabs = (params.get("tabs")?.split(",") ?? ["confirmed", "ideas", "outfits", "past"]) as TabId[];
host.tabMemory.set(`${trip.path}|${tabs.join(",")}`, tab);
const planner = new Planner(host, root.createDiv({ cls: params.get("callout") ? "harness-callout" : "" }), trip, { tabs, header: full || params.get("embedfull") === "1", padded: params.get("embedfull") === "1" ? false : undefined, map: params.get("map") === "1" });
planner.load();
void planner.render().then(async () => {
	if (params.get("modal")) planner.add(day(1));
	const typed = params.get("type");
	const manual = () => [...document.querySelectorAll<HTMLButtonElement>(".modal button")].find(b => b.textContent === "Type it in myself")?.click();
	const find = params.get("find");
	if (find) {
		const box = document.querySelector<HTMLTextAreaElement>(".htp-find-box");
		if (box) { box.value = find; box.dispatchEvent(new Event("input")); }
		document.querySelector<HTMLButtonElement>(".htp-find-go")?.click();
		await new Promise(r => setTimeout(r, 50));
		if (params.get("pick")) document.querySelector<HTMLElement>(".htp-place-row")?.click();
	}
	if (params.get("tap")) {
		const canvas = document.querySelector<HTMLElement>(".htp-map-canvas");
		const r = canvas?.getBoundingClientRect();
		if (canvas && r) canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 0.62, clientY: r.top + r.height * 0.4 }));
		await new Promise(r => setTimeout(r, 50));
	}
	if (typed) {
		manual();
		const input = document.querySelector<HTMLInputElement>(".htp-name-input");
		if (input) { input.value = typed; input.dispatchEvent(new Event("input")); }
		if (params.get("pick")) document.querySelector<HTMLElement>(".suggestion-item")?.click();
		if (params.get("lookup")) {
			document.querySelector(".suggestion-container")?.remove();
			[...document.querySelectorAll<HTMLButtonElement>(".modal button")].find(b => b.textContent === "Look up")?.click();
			await new Promise(r => setTimeout(r, 50));
		}
	}
	if (params.get("menu")) document.querySelectorAll<HTMLButtonElement>(".htp-more")[1]?.click();
	document.body.setAttribute("data-ready", "1");
});
