import { App, PluginSettingTab, Setting } from "obsidian";
import type TravelPlannerPlugin from "./main";
import { FoldingHeadings } from "./settings-headings";
import { MapsProvider, PlannerSettings, PropertyNames, SettingsPatch } from "./settings-model";

type TextKey = { [K in keyof PlannerSettings]: PlannerSettings[K] extends string ? K : never }[keyof PlannerSettings];

type PropertyLabels = [key: keyof PropertyNames, name: string, desc: string][];

/** Property names the whole planner reads. The ones a single feature uses are under its "More". */
const PROPERTY_LABELS: PropertyLabels = [
	["date", "Start date and time", "Trip start date, and when a place or event is scheduled."],
	["endDate", "End date and time", "Trip end date, and when an event ends."],
	["projects", "Trip link", "Property that links places and events to their trip. New notes get the trip added here."],
	["address", "Address", ""],
	["coords", "Coordinates", "Latitude and longitude, used for the map link."],
	["website", "Website", ""],
	["phone", "Phone", ""],
	["notes", "Notes", ""],
	["image", "Image", "Shown as the card thumbnail."],
	["rating", "Rating", ""],
	["visits", "Visits", "On place notes: dates you went there, kept across trips. A place shows on each trip day it was visited."],
];

const OUTFIT_PROPERTIES: PropertyLabels = [
	["dates", "Outfit dates property", "On outfit, make-up and accessory notes: links to the daily notes they're for."],
	["subType", "Make-up type property", "On make-up notes: eyeshadow, eyeliner, lipstick and so on."],
];

const WEATHER_PROPERTIES: PropertyLabels = [
	["location", "Trip location property", "On the trip note: a city (e.g. Reno, NV) or coordinates, for the weather."],
];

const NEW_NOTE_PROPERTIES: PropertyLabels = [
	["menu", "Menu property", "Written when an inline restaurant is converted to a note."],
	["hours", "Opening hours property", "Written when an inline place is converted to a note."],
];

export class PlannerSettingTab extends PluginSettingTab {
	private readonly headings: FoldingHeadings;

	constructor(app: App, private readonly plugin: TravelPlannerPlugin) {
		super(app, plugin);
		this.headings = new FoldingHeadings(app, ["advanced/recognising", "advanced/properties"]);
	}

	display(): void {
		const { containerEl, headings } = this;
		containerEl.empty();
		headings.begin(containerEl);
		const s = this.plugin.config;
		// Each control saves only its own setting (see patchSettings).
		const save = (patch: SettingsPatch) => void this.plugin.saveSettings(patch);
		const text = (el: HTMLElement, name: string, desc: string, key: TextKey, fallback = "", placeholder = "") =>
			new Setting(el).setName(name).setDesc(desc).addText(t => t.setPlaceholder(placeholder).setValue(s[key]).onChange(v => {
				save({ [key]: v.trim() || fallback });
			}));
		const properties = (el: HTMLElement, labels: PropertyLabels) => {
			for (const [key, name, desc] of labels) {
				new Setting(el).setName(name).setDesc(desc).addText(t => t.setValue(s.props[key]).onChange(v => {
					save({ props: { [key]: v.trim() } });
				}));
			}
		};

		const planner = headings.add(containerEl, "planner", "Planner");
		new Setting(planner).setName("Maps").setDesc("Where the map link opens.").addDropdown(d => d
			.addOption("google", "Google")
			.addOption("apple", "Apple")
			.addOption("geo", "Device maps app (Android)")
			.setValue(s.mapsProvider)
			.onChange(v => {
				save({ mapsProvider: v as MapsProvider });
			}));
		new Setting(planner)
			.setName("Look up places online")
			.setDesc("Show a look up button in the add form. It searches an online map only when you tap it, and fills nothing until you confirm the right place.")
			.addToggle(t => t.setValue(s.lookupEnabled).onChange(v => {
				save({ lookupEnabled: v });
			}));

		const outfits = headings.add(containerEl, "outfits", "Outfits");
		new Setting(outfits).setName("Outfit in each day").setDesc("Show each day's outfit in its first card, on the right.").addToggle(t => t.setValue(s.outfitsUnderDays).onChange(v => {
			save({ outfitsUnderDays: v });
		}));
		new Setting(outfits).setName("Outfits tab").setDesc("Show all the trip's outfits in their own tab, powered by your existing base. Works with or without the setting above.").addToggle(t => t.setValue(s.showOutfitsTab).onChange(v => {
			save({ showOutfitsTab: v });
		}));
		const outfitsMore = headings.more(outfits, "outfits");
		text(outfitsMore, "Outfit tag", "", "outfitTag", "outfit");
		new Setting(outfitsMore)
			.setName("Outfit icons")
			.setDesc("Small icons under the outfit, one per line: tag | type | icon, or tag | icon. The first line that matches a note is used.")
			.addTextArea(t => {
				t.setValue(s.outfitExtras).onChange(v => {
					save({ outfitExtras: v });
				});
				t.inputEl.rows = 7;
			});
		text(outfitsMore, "Outfits embed", "Rendered as if it sat in the trip note. Leave the default to keep your existing view.", "outfitsEmbed");
		properties(outfitsMore, OUTFIT_PROPERTIES);

		const weather = headings.add(containerEl, "weather", "Weather");
		new Setting(weather).setName("Weather").setDesc("Show each day's forecast beside its first time. Uses the trip's location and a free online forecast; nothing is written to notes.").addToggle(t => t.setValue(s.showWeather).onChange(v => {
			save({ showWeather: v });
		}));
		new Setting(weather).setName("Temperature").addDropdown(d => d
			.addOption("fahrenheit", "Fahrenheit")
			.addOption("celsius", "Celsius")
			.setValue(s.weatherUnit)
			.onChange(v => {
				save({ weatherUnit: v === "celsius" ? "celsius" : "fahrenheit" });
			}));
		properties(headings.more(weather, "weather"), WEATHER_PROPERTIES);

		const map = headings.add(containerEl, "map", "Map", { desc: "The trip map (a travel-planner block with map)." });
		text(map, "Foursquare key", "For finding places to add. Leave empty to use the key saved in Better Calendars; with neither, OpenStreetMap is searched.", "fsqApiKey", "", "Service API key");
		text(map, "Map tiles", "Address of the map pictures, with {z}, {x} and {y}. Leave empty for OpenStreetMap.", "mapTiles", "", "https://tile.openstreetmap.org/{z}/{x}/{y}.png");

		const newNotes = headings.add(containerEl, "new-notes", "New notes", { desc: "When you turn an entry in a trip into a note." });
		text(newNotes, "Folder for new notes", "Leave empty to create them next to the trip note.", "newNoteFolder", "", "Travel/Places");
		text(newNotes, "Template", "Optional note whose contents start each new note. Its properties are kept and filled in.", "newNoteTemplate", "", "Templates/Place.md");
		properties(headings.more(newNotes, "new-notes"), NEW_NOTE_PROPERTIES);

		const advanced = headings.add(containerEl, "advanced", "Advanced");
		const recognising = headings.add(advanced, "advanced/recognising", "Recognising notes", { nested: true });
		text(recognising, "Trip tag", "Notes with this tag in their properties are trips.", "tripTag", "travel");
		text(recognising, "Not a trip if tagged", "Comma-separated. A flight tagged both travel and event is an event, not a trip.", "tripExcludeTags");
		text(recognising, "Place tag", "", "placeTag", "place");
		text(recognising, "Event tag", "", "eventTag", "event");
		text(recognising, "Ignore notes tagged", "Comma-separated.", "excludeTags");
		text(recognising, "Ignore folders", "Comma-separated folder names, e.g. templates.", "excludeFolders");
		properties(headings.add(advanced, "advanced/properties", "Property names", { nested: true }), PROPERTY_LABELS);
	}
}
