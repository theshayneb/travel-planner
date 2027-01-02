/** The planner UI. Used by the `travel-planner` block inside Trip notes and by the full-screen view. */
import { App, Component, MarkdownRenderer, Menu, moment, Notice, requestUrl, setIcon, TFile } from "obsidian";
import { bucketOf, groupByDay, groupIdeas, localDate, mergeItems, tripDays } from "./itinerary";
import { LookupResult, lookupUrl, parseResults } from "./lookup";
import { mapsUrl } from "./maps";
import { categoryOf, DisplayItem, newId, TravelData, TravelItem } from "./model";
import { ActivityModal, ActivityModalOptions, renderPlaceRow, SubmitExtra } from "./modals/activity";
import { distanceMetres, FoundPlace, LatLng, sameName } from "./place-search";
import { placeFinder } from "./place-service";
import { confirm } from "./modals/confirm";
import { displayName, parseCoords, splitDateTime } from "./notes";
import { PlannerSettings } from "./settings-model";
import { addItem, removeItem, replaceItem } from "./storage";
import { matchNotes, NoteMatch } from "./search";
import { collectOutfits, DayOutfits, parseExtras } from "./outfits";
import { TabId } from "./tabs";
import { DayWeather, weatherIcon } from "./weather";
import { WeatherService } from "./weather-service";
import { DEFAULT_TILES, detailFor, fitView, layoutView, MapView, OSM_ATTRIBUTION, panView, pointAt, project, zoomView } from "./trip-map";
import { loadTile } from "./tile-loader";
import { TripVault } from "./vault";

const TAB_LABELS: Record<TabId, string> = { confirmed: "Confirmed", ideas: "Ideas", outfits: "Outfits", past: "Past" };
const TAB_ICONS: Record<TabId, string> = { confirmed: "calendar-check", ideas: "lightbulb", outfits: "shirt", past: "history" };

export interface PlannerHost {
	app: App;
	vault: TripVault;
	getSettings: () => PlannerSettings;
	weather: WeatherService;
	/** Remembers the open tab per Trip while Obsidian runs, so re-renders keep it. */
	tabMemory: Map<string, TabId>;
}

export interface PlannerOptions {
	tabs: TabId[];
	/** Full-screen view: show the Trip title, dates and the main actions. */
	header: boolean;
	/** The full-screen view's own padding and width limit (not for a planner embedded in a note). */
	padded?: boolean;
	/** Show only the map of the trip's places (a `travel-planner` block with `map`). */
	map?: boolean;
}

export class Planner extends Component {
	/** Notes currently on screen; a change to any of them re-renders the planner. */
	readonly shown = new Set<string>();
	private renderTimer: number | null = null;
	private rendering = false;
	private pending = false;
	/** Tab currently shown by this planner. */
	private current: TabId | undefined;
	/** The trip's days, for the add form. */
	private days: string[] = [];
	/** Outfits and extras by day, when outfit cards are on. */
	private outfitsByDay = new Map<string, DayOutfits>();
	/** Weather by day for the trip's Location, when known. */
	private weatherByDay: Record<string, DayWeather> | null = null;
	/** The trip map's view after zooming or dragging; null while it shows all the places. */
	private mapView: MapView | null = null;
	private listening = false;

	constructor(
		private readonly host: PlannerHost,
		readonly el: HTMLElement,
		public trip: TFile,
		private readonly options: PlannerOptions,
	) {
		super();
	}

	onunload(): void {
		if (this.renderTimer !== null) window.clearTimeout(this.renderTimer);
		this.el.empty();
	}

	/** Debounced re-render: Sync can deliver several changes in quick succession. */
	refreshSoon(): void {
		if (this.renderTimer !== null) window.clearTimeout(this.renderTimer);
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = null;
			void this.render();
		}, 250);
	}

	async render(): Promise<void> {
		if (this.rendering) {
			this.pending = true;
			return;
		}
		this.rendering = true;
		try {
			await this.draw();
		} finally {
			this.rendering = false;
			if (this.pending) {
				this.pending = false;
				void this.render();
			}
		}
	}

	private get app(): App {
		return this.host.app;
	}

	private async draw(): Promise<void> {
		const { vault } = this.host;
		const s = this.host.getSettings();
		const trip = this.trip;
		let data: TravelData = { version: 1, items: [] };
		let error: string | null = null;
		try {
			data = await vault.read(trip);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
		const items = mergeItems(data.items, vault.linkedNotes(trip), p => vault.noteDetails(p));
		const today = localDate(new Date());
		const fm = vault.frontmatter(trip) ?? {};
		const tripStart = splitDateTime(fm[s.props.date]).date;
		const tripEnd = splitDateTime(fm[s.props.endDate]).date;
		this.days = tripDays(tripStart, tripEnd);

		this.shown.clear();
		this.shown.add(trip.path);
		for (const i of items) if (i.path) this.shown.add(i.path);

		this.outfitsByDay = new Map();
		if (s.outfitsUnderDays) {
			const cfg = { outfitTag: s.outfitTag, datesProp: s.props.dates, typeProp: s.props.subType, extras: parseExtras(s.outfitExtras) };
			const dated = new Set(items.map(i => i.date).filter((d): d is string => !!d));
			this.outfitsByDay = collectOutfits(vault.outfitNotes(cfg), dated, cfg);
			for (const day of this.outfitsByDay.values()) for (const o of [...day.outfits, ...day.extras]) this.shown.add(o.path);
		}
		this.weatherByDay = this.weatherFor(fm[s.props.location]);

		const el = this.el;
		el.empty();
		el.addClass("htp-planner");
		if (!this.listening) {
			// Inside a callout in Live Preview, a mousedown would otherwise put the editor's cursor into the callout and
			// show its source instead of letting the button work.
			this.registerDomEvent(el, "mousedown", e => e.stopPropagation());
			this.listening = true;
		}
		el.toggleClass("htp-planner--full", this.options.padded ?? this.options.header);
		el.toggleClass("htp-planner--embedded-full", this.options.header && this.options.padded === false);
		el.toggleClass("htp-has-weather", !!this.weatherByDay);

		if (this.options.header) this.drawHeader(el, tripStart, tripEnd);
		if (error) {
			const box = el.createDiv({ cls: "htp-error" });
			setIcon(box.createSpan({ cls: "htp-error-icon" }), "triangle-alert");
			box.createSpan({ text: `${error} Fix or remove the travel-planner-data block in the trip note; the planner will not write until it is valid.` });
		}
		const spots = items.map(i => parseCoords(i.coords)).filter((c): c is [number, number] => !!c);
		this.tripCentre = spots.length
			? { lat: spots.reduce((a, c) => a + c[0], 0) / spots.length, lng: spots.reduce((a, c) => a + c[1], 0) / spots.length }
			: null;
		if (this.options.map) {
			this.drawTripMap(el, items);
			return;
		}

		// The Outfits tab has its own setting, separate from the outfits shown in each day.
		const tabs = this.options.tabs.filter(t => t !== "outfits" || s.showOutfitsTab);
		// The tab this planner shows: the one last clicked in it; for a multi-tab block in a note, the one last clicked in
		// that block (it is redrawn whenever the note re-renders); otherwise the first tab. The full-screen view always
		// starts on Confirmed.
		const memoryKey = `${trip.path}|${tabs.join(",")}`;
		let active = this.current ?? (this.options.header ? undefined : this.host.tabMemory.get(memoryKey));
		if (!active || !tabs.includes(active)) active = tabs[0];

		const bar = tabs.length > 1 ? el.createDiv({ cls: "htp-tabs", attr: { role: "tablist" } }) : null;
		const body = el.createDiv({ cls: "htp-body" });

		const counts: Record<TabId, number> = { confirmed: 0, ideas: 0, outfits: 0, past: 0 };
		for (const i of items) counts[bucketOf(i.date, today)]++;

		const show = (tab: TabId) => {
			this.current = tab;
			bar?.querySelectorAll(".htp-tab").forEach(b => b.toggleClass("is-active", b.getAttr("data-tab") === tab));
			body.empty();
			if (tab === "confirmed") this.drawDays(body, items.filter(i => bucketOf(i.date, today) === "confirmed"), "Nothing scheduled from today on. Add an activity, or give an idea a date.");
			if (tab === "past") this.drawDays(body, items.filter(i => bucketOf(i.date, today) === "past"), "Nothing in the past yet.");
			if (tab === "ideas") this.drawIdeas(body, items.filter(i => !i.date));
			if (tab === "outfits") this.drawOutfits(body);
		};

		if (bar) {
			for (const tab of tabs) {
				const b = bar.createEl("button", { cls: "htp-tab", attr: { "data-tab": tab, role: "tab" } });
				setIcon(b.createSpan({ cls: "htp-tab-icon" }), TAB_ICONS[tab]);
				b.createSpan({ text: TAB_LABELS[tab] });
				if (tab !== "outfits" && counts[tab]) b.createSpan({ cls: "htp-count", text: String(counts[tab]) });
				b.onClickEvent(() => {
					if (!this.options.header) this.host.tabMemory.set(memoryKey, tab);
					show(tab);
				});
			}
		}
		show(active);
	}

	/**
	 * A small map of every place on the trip that has coordinates (`Geolink`, or coordinates typed into an activity),
	 * fitted to show them all. Tapping a marker opens its note, or the maps app for an activity without one.
	 */
	private drawTripMap(el: HTMLElement, items: DisplayItem[]): void {
		const places = new Map<string, { item: DisplayItem; at: [number, number] }>();
		for (const item of items) {
			const at = parseCoords(item.coords);
			if (!at) continue;
			const key = item.path ?? item.id;
			if (!places.has(key)) places.set(key, { item, at });
		}
		const card = el.createDiv({ cls: "htp-map" });
		const list = [...places.values()];
		const points = list.map(p => p.at);
		const tiles = this.host.getSettings().mapTiles.trim() || DEFAULT_TILES;
		// Sharp tiles for how big the map really is on this screen (the card is drawn before it's shown, so a pane
		// that hasn't been laid out yet counts as a wide desktop pane).
		const shown = card.clientWidth || el.clientWidth || 900;
		const detail = detailFor(shown, el.ownerDocument.defaultView?.devicePixelRatio ?? 1, MAP_W);
		const opts = { width: MAP_W, height: MAP_H, tiles, detail };
		const fit = fitView(points, opts);
		if (!fit) {
			card.addClass("is-empty");
			card.createDiv({ cls: "htp-map-empty", text: "No places on this trip have coordinates yet. Add a Geolink to a place note to see it here." });
			return;
		}
		// Keep a zoomed or moved map where it was when the planner redraws (e.g. after Sync).
		let view = this.mapView ?? fit;
		const canvas = card.createDiv({ cls: "htp-map-canvas" });
		// OpenStreetMap has no dark map: darken it in dark themes.
		canvas.toggleClass("htp-map--darken", tiles === DEFAULT_TILES && el.ownerDocument.body.hasClass("theme-dark"));
		const layer = canvas.createDiv({ cls: "htp-map-layer" });
		/** Where the map was last tapped, while its "Places here" list is open. */
		let tapped: LatLng | null = null;

		const paint = () => {
			layer.empty();
			const layout = layoutView(points, view, opts);
			for (const t of layout.tiles) {
				const img = layer.createEl("img", { cls: "htp-map-tile", attr: { alt: "", draggable: "false" } });
				img.setCssProps({ "--htp-left": `${t.left}%`, "--htp-top": `${t.top}%`, "--htp-w": `${t.width}%`, "--htp-h": `${t.height}%` });
				void loadTile(t.url).then(src => {
					if (src) img.setAttr("src", src);
					else img.addClass("is-missing");
				});
			}
			list.forEach(({ item }, i) => {
				const pos = layout.points[i];
				if (pos.left < -5 || pos.left > 105 || pos.top < -10 || pos.top > 110) return;
				const name = displayName(item.name);
				const cat = categoryOf(item.category, item.kind);
				const marker = layer.createEl("button", { cls: `htp-map-marker htp-family-${cat.family}`, attr: { "aria-label": name, title: name } });
				// The category's icon on its colour, like the cards.
				setIcon(marker, cat.icon);
				marker.setCssProps({ "--htp-left": `${pos.left}%`, "--htp-top": `${pos.top}%` });
				marker.onClickEvent(e => {
					e.preventDefault();
					e.stopPropagation();
					if (item.path && !item.missing) this.openNote(item.path);
					else {
						const url = mapsUrl(item, this.host.getSettings().mapsProvider);
						if (url) window.open(url);
					}
				});
			});
			if (tapped) {
				const w = project(tapped.lat, tapped.lng, view.zoom);
				const ring = layer.createDiv({ cls: "htp-map-tap" });
				ring.setCssProps({ "--htp-left": `${((w.x - (view.x - MAP_W / 2)) / MAP_W) * 100}%`, "--htp-top": `${((w.y - (view.y - MAP_H / 2)) / MAP_H) * 100}%` });
			}
			// Zoomed in past the fitted view: one-finger drags pan the map instead of scrolling the page.
			canvas.toggleClass("is-zoomed", view.zoom > fit.zoom);
		};
		let queued = false;
		const update = (next: MapView) => {
			view = next;
			this.mapView = next.zoom === fit.zoom && next.x === fit.x && next.y === fit.y ? null : next;
			if (queued) return;
			queued = true;
			window.requestAnimationFrame(() => {
				queued = false;
				paint();
			});
		};
		/** A pointer position in canvas pixels (the canvas is drawn at MAP_W × MAP_H and scaled to the card). */
		const at = (e: MouseEvent): [number, number] => {
			const r = canvas.getBoundingClientRect();
			return [((e.clientX - r.left) * MAP_W) / (r.width || MAP_W), ((e.clientY - r.top) * MAP_H) / (r.height || MAP_H)];
		};

		// Zoom buttons: in, out, and back to all the trip's places.
		const controls = canvas.createDiv({ cls: "htp-map-controls" });
		const control = (icon: string, label: string, run: () => void) => {
			const b = controls.createEl("button", { cls: "htp-map-control", attr: { "aria-label": label, title: label } });
			setIcon(b, icon);
			b.onClickEvent(e => {
				e.preventDefault();
				e.stopPropagation();
				run();
			});
		};
		control("plus", "Zoom in", () => update(zoomView(view, 1, MAP_W / 2, MAP_H / 2, MAP_W, MAP_H)));
		control("minus", "Zoom out", () => update(zoomView(view, -1, MAP_W / 2, MAP_H / 2, MAP_W, MAP_H)));
		control("locate-fixed", "Show all places", () => update(fit));

		// Ctrl (⌘ on Mac) + wheel, and trackpad pinch, zoom around the pointer. A plain wheel still scrolls the note.
		let wheel = 0;
		this.registerDomEvent(canvas, "wheel", (e: WheelEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			wheel += e.deltaY;
			if (Math.abs(wheel) < 40) return;
			const [x, y] = at(e);
			update(zoomView(view, wheel < 0 ? 1 : -1, x, y, MAP_W, MAP_H));
			wheel = 0;
		}, { passive: false });

		// Drag to pan (mouse always; touch once zoomed in, see .is-zoomed).
		let drag: { id: number; x: number; y: number; start: MapView } | null = null;
		/** A drag just ended: the click that follows it isn't a tap. */
		let dragged = false;
		this.registerDomEvent(canvas, "pointerdown", (e: PointerEvent) => {
			if ((e.target as HTMLElement).closest("button")) return;
			if (e.pointerType === "touch" && view.zoom <= fit.zoom) return;
			const [x, y] = at(e);
			drag = { id: e.pointerId, x, y, start: view };
			dragged = false;
			canvas.setPointerCapture?.(e.pointerId);
			canvas.addClass("is-dragging");
		});
		this.registerDomEvent(canvas, "pointermove", (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			const [x, y] = at(e);
			if (!dragged && Math.hypot(x - drag.x, y - drag.y) < 6) return;
			dragged = true;
			update(panView(drag.start, x - drag.x, y - drag.y));
		});
		const stop = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			drag = null;
			canvas.removeClass("is-dragging");
		};
		this.registerDomEvent(canvas, "pointerup", stop);
		this.registerDomEvent(canvas, "pointercancel", stop);

		// Tap (or click) a spot that isn't a pin: the places there, to add to the trip.
		this.registerDomEvent(canvas, "click", (e: MouseEvent) => {
			if ((e.target as HTMLElement).closest("button")) return;
			if (dragged) {
				dragged = false;
				return;
			}
			const [x, y] = at(e);
			const [lat, lng] = pointAt(view, x, y, MAP_W, MAP_H);
			tapped = { lat, lng };
			paint();
			this.placesHere(sheet, tapped, () => {
				const [clat, clng] = pointAt(view, MAP_W / 2, MAP_H / 2, MAP_W, MAP_H);
				return { lat: clat, lng: clng };
			}, () => {
				tapped = null;
				paint();
			});
		});

		paint();
		card.createDiv({ cls: "htp-map-credit", text: OSM_ATTRIBUTION });
		const sheet = el.createDiv({ cls: "htp-map-sheet" });
	}

	/** "Places here" under the map: what's at the tapped spot, a way to add just the spot, and a search of the area. */
	private placesHere(sheet: HTMLElement, spot: LatLng, centre: () => LatLng, close: () => void): void {
		const s = this.host.getSettings();
		const finder = placeFinder(this.app, s.fsqApiKey, s.lookupEnabled);
		const miles = s.weatherUnit !== "celsius";
		const token = {};
		this.sheetToken = token;
		sheet.empty();
		sheet.addClass("is-open");
		const head = sheet.createDiv({ cls: "htp-map-sheet-head" });
		head.createSpan({ text: "Places here" });
		const x = head.createEl("button", { cls: "htp-map-sheet-close", attr: { "aria-label": "Close" } });
		setIcon(x, "x");
		x.onClickEvent(() => {
			this.sheetToken = null;
			sheet.empty();
			sheet.removeClass("is-open");
			close();
		});
		const list = sheet.createDiv({ cls: "htp-find-results" });
		const pick = (p: FoundPlace) => this.add(undefined, p);
		const spotRow = () => {
			const just: FoundPlace = { name: "", category: "place", type: "Spot", address: "", ...spot };
			const row = list.createEl("button", { cls: "htp-place-row" });
			setIcon(row.createSpan({ cls: "htp-place-icon" }), "map-pin");
			const text = row.createDiv({ cls: "htp-place-text" });
			text.createDiv({ cls: "htp-place-name", text: "Just this spot" });
			text.createDiv({ cls: "htp-place-address", text: "Add it with a name you choose" });
			row.onClickEvent(() => pick(just));
		};
		const show = (places: FoundPlace[], empty: string) => {
			if (this.sheetToken !== token) return;
			list.empty();
			if (!places.length) list.createDiv({ cls: "htp-find-message", text: empty });
			places.forEach((p, i) => renderPlaceRow(list, p, i === 0, miles, () => pick(p)));
			spotRow();
		};
		if (finder) {
			list.createDiv({ cls: "htp-find-message", text: "Looking…" });
			finder.at(spot).then(
				places => show(places, "Nothing listed right here."),
				(e: unknown) => show([], e instanceof Error ? e.message : String(e)),
			);
			const search = sheet.createEl("input", { cls: "htp-map-search", attr: { type: "search", placeholder: "Search this area…", "aria-label": "Search this area" } });
			search.addEventListener("keydown", e => {
				if (e.key !== "Enter" || e.isComposing || !search.value.trim()) return;
				const q = search.value.trim();
				list.empty();
				list.createDiv({ cls: "htp-find-message", text: "Searching…" });
				finder.search(q, centre()).then(
					places => show(places, `Nothing found for “${q}” here.`),
					(err: unknown) => show([], err instanceof Error ? err.message : String(err)),
				);
			});
			sheet.createDiv({ cls: "htp-find-credit", text: finder.source === "foursquare" ? "Places from Foursquare" : "Data © OpenStreetMap contributors" });
		} else {
			spotRow();
		}
	}

	/** The open "Places here" list, so an older answer doesn't replace a newer one. */
	private sheetToken: object | null = null;

	private drawHeader(el: HTMLElement, start?: string, end?: string): void {
		const head = el.createDiv({ cls: "htp-header" });
		// The trip's name and dates are the link to its note.
		const name = displayName(this.trip.basename);
		const title = head.createEl("a", { cls: "htp-title", href: "#", attr: { "aria-label": `Open ${name}` } });
		title.onClickEvent(e => {
			e.preventDefault();
			e.stopPropagation();
			void this.app.workspace.getLeaf(false).openFile(this.trip);
		});
		title.createEl("h2", { text: name });
		if (start) {
			const a = moment(start, "YYYY-MM-DD");
			const b = end ? moment(end, "YYYY-MM-DD") : null;
			const range = b && !b.isSame(a, "day")
				? `${a.format(a.isSame(b, "year") ? "ddd, MMM D" : "ddd, MMM D, YYYY")} – ${b.format("ddd, MMM D, YYYY")}`
				: a.format("ddd, MMM D, YYYY");
			title.createDiv({ cls: "htp-dates", text: range });
		}
	}

	private drawDays(body: HTMLElement, items: DisplayItem[], emptyText: string): void {
		const groups = groupByDay(items);
		if (!groups.length) {
			body.createDiv({ cls: "htp-empty", text: emptyText });
			return;
		}
		const today = localDate(new Date());
		for (const g of groups) {
			const day = body.createDiv({ cls: "htp-day" });
			const head = day.createDiv({ cls: "htp-day-head" });
			const m = moment(g.date, "YYYY-MM-DD");
			head.createSpan({ cls: "htp-day-name", text: m.format("dddd") });
			head.createSpan({ cls: "htp-day-date", text: m.format("MMM D, YYYY") });
			if (g.date === today) head.createSpan({ cls: "htp-today", text: "Today" });
			const add = head.createEl("button", { cls: "clickable-icon htp-day-add", attr: { "aria-label": `Add to ${m.format("ddd, MMM D")}` } });
			setIcon(add, "plus");
			add.onClickEvent(() => this.add(g.date));
			// The day's weather sits beside the time on its first card.
			const weather = this.weatherByDay?.[g.date];
			// The day's weather and outfit go on its first card.
			const outfits = this.host.getSettings().outfitsUnderDays;
			let first = true;
			const draw = (item: DisplayItem) => {
				this.drawCard(day, item, first ? weather : undefined, first && outfits ? { date: g.date, past: g.date < today } : undefined);
				first = false;
			};
			for (const item of g.timed) draw(item);
			if (g.untimed.length) {
				if (g.timed.length) day.createDiv({ cls: "htp-anytime", text: "Any time" });
				for (const item of g.untimed) draw(item);
			}
		}
	}

	/** Cached weather, or start fetching it and redraw when it arrives. */
	private weatherFor(location: unknown): Record<string, DayWeather> | null {
		const s = this.host.getSettings();
		const text: unknown = Array.isArray(location) ? location[0] : location;
		if (!s.showWeather || typeof text !== "string" || !text.trim()) return null;
		const cached = this.host.weather.cached(text, s.weatherUnit);
		if (cached !== undefined) return cached;
		void this.host.weather.load(text, s.weatherUnit).then(days => {
			if (days) this.refreshSoon();
		});
		return null;
	}

	private drawWeather(parent: HTMLElement, w: DayWeather): void {
		const { icon, label } = weatherIcon(w.code);
		const rain = w.rain !== null && w.rain >= RAIN_MIN ? w.rain : null;
		const box = parent.createDiv({ cls: "htp-wx", attr: { "aria-label": `${label}, high ${w.hi}°, low ${w.lo}°${rain !== null ? `, ${rain}% chance of rain` : ""}` } });
		// One line each: the sky, ↑ high, ↓ low, and the chance of rain when there is one.
		setIcon(box.createDiv({ cls: "htp-wx-icon" }), icon);
		const line = (cls: string, lineIcon: string, text: string) => {
			const row = box.createDiv({ cls: `htp-wx-line ${cls}` });
			setIcon(row.createSpan({ cls: "htp-wx-mark" }), lineIcon);
			row.createSpan({ text });
		};
		line("htp-wx-hi", "arrow-up", `${w.hi}°`);
		line("htp-wx-lo", "arrow-down", `${w.lo}°`);
		if (rain !== null) line("htp-wx-rain", "droplet", `${rain}%`);
	}

	/** The day's outfit, inside its first card: photo, more outfits, icons for make-up and accessories, or "+ pick". */
	private drawOutfitCard(parent: HTMLElement, date: string, past: boolean): void {
		const data = this.outfitsByDay.get(date);
		if (!data && past) return;
		parent.addClass("has-outfit");
		const card = parent.createDiv({ cls: "htp-outfit" });
		const [first, ...more] = data?.outfits ?? [];
		// Clicks open the outfit's note. The plugin keeps them to itself so image viewers and other click handlers
		// don't treat a tap on the photo as "show this picture".
		const opener = (el: HTMLElement, path: string) => {
			el.onClickEvent(e => {
				e.preventDefault();
				e.stopPropagation();
				this.openNote(path);
			});
		};
		if (first) {
			const name = displayName(first.name);
			const photo = card.createEl("button", { cls: "htp-outfit-photo", attr: { "aria-label": `Open ${name}` } });
			if (first.image) photo.createEl("img", { attr: { src: first.image, alt: "", loading: "lazy", draggable: "false" } });
			else photo.createSpan({ cls: "htp-outfit-name", text: name });
			opener(photo, first.path);
			if (first.image) opener(card.createEl("button", { cls: "htp-outfit-title", text: name, attr: { "aria-label": `Open ${name}` } }), first.path);
		} else {
			card.createDiv({ cls: "htp-outfit-photo is-empty", text: past ? "" : "+ pick" });
		}
		for (const o of more) {
			opener(card.createEl("button", { cls: "htp-outfit-more", text: `+ ${displayName(o.name)}` }), o.path);
		}
		if (data?.extras.length) {
			const icons = card.createDiv({ cls: "htp-outfit-icons" });
			for (const x of data.extras) {
				opener(icons.createEl("button", { cls: "htp-outfit-extra", text: x.icon ?? "•", attr: { "aria-label": displayName(x.name) } }), x.path);
			}
		}
	}

	private drawIdeas(body: HTMLElement, items: DisplayItem[]): void {
		const groups = groupIdeas(items);
		if (!groups.length) {
			body.createDiv({ cls: "htp-empty", text: "No ideas yet. Add one without a date to keep it here." });
			return;
		}
		for (const g of groups) {
			const group = body.createDiv({ cls: "htp-idea-group" });
			group.createDiv({ cls: "htp-group-head", text: g.label });
			for (const item of g.items) this.drawCard(group, item);
		}
	}

	private drawOutfits(body: HTMLElement): void {
		const s = this.host.getSettings();
		const wrap = body.createDiv({ cls: "htp-outfits" });
		// The existing Base embed, rendered as if it sat in the Trip note, so `this` still means the Trip.
		void MarkdownRenderer.render(this.app, s.outfitsEmbed, wrap, this.trip.path, this);
		const open = body.createDiv({ cls: "htp-outfits-fallback" });
		const b = open.createEl("button", { text: "Open outfits in the trip note" });
		b.onClickEvent(() => void this.app.workspace.getLeaf(false).openFile(this.trip));
	}

	private drawCard(parent: HTMLElement, item: DisplayItem, weather?: DayWeather, outfit?: { date: string; past: boolean }): void {
		const cat = categoryOf(item.category, item.kind);
		const card = parent.createDiv({ cls: `htp-card htp-family-${cat.family}` });
		if (["event", "stay"].includes(cat.family)) card.addClass("htp-card--booking");
		// Today's events (notes tagged "event", or Show/Event activities) stand out in the dashboard's alert pink.
		if (item.kind === "event" && item.date === localDate(new Date())) card.addClass("htp-card--today-event");

		const column = card.createDiv({ cls: "htp-when" });
		// Timed cards keep room for the weather so their times line up; only the day's first card fills it.
		// Untimed cards without weather stay compact.
		const withSlot = !!this.weatherByDay && (!!item.time || !!weather);
		if (withSlot) {
			column.addClass("htp-when--wx");
			const slot = column.createDiv({ cls: "htp-wx-slot" });
			if (weather) this.drawWeather(slot, weather);
		}
		const when = withSlot ? column.createDiv({ cls: "htp-when-time" }) : column;
		if (item.time) {
			when.createDiv({ cls: "htp-time", text: formatTime(item.time) });
			if (item.endTime) when.createDiv({ cls: "htp-end", text: formatTime(item.endTime) });
		} else {
			card.addClass("htp-card--untimed");
			setIcon(when.createDiv({ cls: "htp-when-icon" }), cat.icon);
		}

		const main = card.createDiv({ cls: "htp-main" });
		const title = main.createDiv({ cls: "htp-card-title" });
		if (item.time) setIcon(title.createSpan({ cls: "htp-icon" }), cat.icon);
		// Tapping the name opens its note, when there is one.
		const hasNote = !!item.path && !item.missing;
		const name = title.createEl(hasNote ? "a" : "span", { cls: "htp-name", text: item.name });
		if (hasNote) {
			name.addClass("htp-name-link");
			name.setAttr("href", "#");
			name.onClickEvent(e => {
				e.preventDefault();
				e.stopPropagation();
				this.openNote(item.path ?? "");
			});
		}
		title.createSpan({ cls: "htp-chip", text: cat.label });
		if (item.rating) title.createSpan({ cls: "htp-rating", text: item.rating });

		if (item.missing) {
			// A visit whose note is gone: say so briefly and offer to take it off the trip.
			const warn = main.createDiv({ cls: "htp-warning" });
			warn.createSpan({ text: "Its note was deleted or moved outside Obsidian." });
			const drop = warn.createEl("button", { cls: "htp-warning-action", text: "Remove from trip" });
			drop.onClickEvent(e => {
				e.stopPropagation();
				void this.remove(item);
			});
		}
		const details: [string, string | undefined][] = [
			["map-pin", item.address],
			["clock", item.hours],
			["chef-hat", item.cuisine],
			["badge-dollar-sign", item.price],
			["plane", item.carrier],
			["bookmark-check", item.reservation],
			["hash", item.confirmation],
			["calendar-range", item.endDate ? `Until ${moment(item.endDate, "YYYY-MM-DD").format("ddd, MMM D")}` : undefined],
		];
		for (const [icon, value] of details) {
			if (!value) continue;
			const row = main.createDiv({ cls: "htp-detail" });
			setIcon(row.createSpan({ cls: "htp-detail-icon" }), icon);
			row.createSpan({ text: value });
		}
		if (item.notes) main.createDiv({ cls: "htp-notes", text: item.notes });
		if (item.visitNotes) main.createDiv({ cls: "htp-notes htp-visit-notes", text: item.visitNotes });

		// Links row only when there are links, so cards without any don't get an empty strip.
		const actions = createDiv({ cls: "htp-actions" });
		const map = mapsUrl(item, this.host.getSettings().mapsProvider);
		if (map && (item.address || item.coords)) this.link(actions, "map", "Map", map);
		if (item.menu) this.link(actions, "book-open", "Menu", item.menu);
		if (item.website) this.link(actions, "globe", "Website", item.website);
		if (item.phone) this.link(actions, "phone", "Call", `tel:${item.phone.replace(/[^\d+]/g, "")}`);
		if (item.tickets && /^https?:/i.test(item.tickets)) this.link(actions, "ticket", "Tickets", item.tickets);

		if (actions.childElementCount) main.appendChild(actions);

		if (outfit) this.drawOutfitCard(card, outfit.date, outfit.past);

		// Open note / schedule / edit / delete: buttons in the card's top-right corner; on phones, one "⋯" menu
		// beside the name instead (the CSS shows one or the other), so cards don't need a row of buttons.
		const doable = this.cardActions(item);
		const tools = card.createDiv({ cls: "htp-tools" });
		for (const a of doable) this.tool(tools, a.icon, a.label, a.run);
		if (doable.length) {
			const more = title.createEl("button", { cls: "clickable-icon htp-more", attr: { "aria-label": "More actions" } });
			setIcon(more, "ellipsis");
			more.onClickEvent(e => {
				e.preventDefault();
				e.stopPropagation();
				const menu = new Menu();
				for (const a of doable) {
					menu.addItem(i => i.setTitle(a.label).setIcon(a.icon).setWarning(!!a.warning).onClick(() => a.run()));
				}
				menu.showAtMouseEvent(e);
			});
		}

		if (item.imageSrc) {
			card.addClass("has-image");
			card.createEl("img", { cls: "htp-thumb", attr: { src: item.imageSrc, alt: "", loading: "lazy" } });
		}
	}

	private link(parent: HTMLElement, icon: string, text: string, href: string): void {
		const a = parent.createEl("a", { cls: "htp-link external-link", href, attr: { target: "_blank", rel: "noopener" } });
		setIcon(a.createSpan({ cls: "htp-link-icon" }), icon);
		a.createSpan({ text });
	}

	/** What a card can do, in order: open its note, then schedule or edit, convert and delete. */
	private cardActions(item: DisplayItem): { icon: string; label: string; run: () => void; warning?: boolean }[] {
		const out: { icon: string; label: string; run: () => void; warning?: boolean }[] = [];
		if (item.path && !item.missing) out.push({ icon: "file-text", label: "Open note", run: () => this.openNote(item.path ?? "") });
		if (item.origin === "legacy") {
			out.push({ icon: "calendar-plus", label: item.date ? "Schedule another visit" : "Schedule", run: () => this.scheduleNote(item) });
		} else {
			out.push({ icon: "pencil", label: "Edit", run: () => void this.edit(item.id) });
			if (item.origin === "inline") out.push({ icon: "file-plus", label: "Convert to note", run: () => void this.convert(item.id) });
			out.push({ icon: "trash-2", label: item.origin === "visit" ? "Remove from trip" : "Delete", run: () => void this.remove(item), warning: true });
		}
		return out;
	}

	private tool(parent: HTMLElement, icon: string, label: string, run: () => void): void {
		const b = parent.createEl("button", { cls: "clickable-icon htp-tool", attr: { "aria-label": label } });
		setIcon(b, icon);
		b.onClickEvent(e => {
			e.stopPropagation();
			run();
		});
	}

	private openNote(path: string): void {
		const file = this.app.vault.getFileByPath(path);
		if (file) void this.app.workspace.getLeaf(false).openFile(file);
	}

	// ---- Actions. Every write goes through TripVault.change (atomic, data block only) and then re-renders. ----

	private async write(fn: (d: TravelData) => TravelData): Promise<void> {
		await this.host.vault.change(this.trip, fn);
		this.refreshSoon();
	}

	add(defaultDate: string | undefined, place?: FoundPlace): void {
		// Works before the planner has drawn (e.g. from the command), so read the trip's days here.
		const s = this.host.getSettings();
		const fm = this.host.vault.frontmatter(this.trip) ?? {};
		this.days = tripDays(splitDateTime(fm[s.props.date]).date, splitDateTime(fm[s.props.endDate]).date);
		let notes: NoteMatch[] | null = null;
		const location = fm[s.props.location];
		const options: ActivityModalOptions = {
			defaultDate,
			tripDays: this.days,
			lookup: this.lookup(),
			findNotes: q => matchNotes(q, (notes ??= this.host.vault.noteMatches())),
			findPlace: placeFinder(this.app, s.fsqApiKey, s.lookupEnabled) ?? undefined,
			near: this.tripCentre,
			area: typeof location === "string" ? location : "",
			miles: s.weatherUnit !== "celsius",
			place,
			matchNote: p => this.noteFor(p),
			noteFolder: s.newNoteFolder.trim() || this.trip.parent?.path || "",
			onSubmit: (item, extra) => this.addEntry(item, extra),
		};
		new ActivityModal(this.app, options).open();
	}

	/** Middle of the trip's places with coordinates, to search near; set when the planner draws. */
	private tripCentre: LatLng | null = null;

	private async addEntry(item: TravelItem, extra?: SubmitExtra): Promise<void> {
		await this.write(d => {
			if (item.source === "note" && d.items.some(i => i.source === "note" && i.path === item.path && (i.date ?? "") === (item.date ?? ""))) {
				throw new Error(`${item.name} is already on the trip${item.date ? " that day" : ""}.`);
			}
			return addItem(d, item);
		});
		if (extra?.asNote) {
			const note = await this.host.vault.convertToNote(this.trip, item);
			new Notice(`Created ${note.path}`);
		} else if (extra?.fill && item.path) {
			await this.host.vault.fillMissing(item.path, extra.fill);
		}
		this.refreshSoon();
	}

	/** The note you already have for a found place: same name, and near it (or with no coordinates to say). */
	private noteFor(p: FoundPlace): NoteMatch | null {
		const s = this.host.getSettings();
		for (const note of this.host.vault.noteMatches()) {
			if (!sameName(note.name, p.name)) continue;
			const file = this.app.vault.getFileByPath(note.path);
			const at = parseCoords(file ? (this.host.vault.frontmatter(file) ?? {})[s.props.coords] as string | undefined : undefined);
			if (!at || distanceMetres({ lat: at[0], lng: at[1] }, p) < 300) return note;
		}
		return null;
	}

	/** Gives a linked legacy note an itinerary record on this Trip (the note itself is not changed). */
	private scheduleNote(item: DisplayItem): void {
		const visit: TravelItem = {
			id: newId(), source: "note", path: item.path, name: item.name, kind: item.kind, category: item.category,
			date: item.date, time: item.time,
		};
		new ActivityModal(this.app, { item: visit, tripDays: this.days, onSubmit: v => this.write(d => addItem(d, v)) }).open();
	}

	/** OpenStreetMap search for the add form, unless turned off in settings. One request per tap. */
	private lookup(): ((name: string, address: string) => Promise<LookupResult[]>) | undefined {
		if (!this.host.getSettings().lookupEnabled) return undefined;
		return async (name, address) => {
			const response = await requestUrl({
				url: lookupUrl(name, address),
				headers: {
					"User-Agent": "Obsidian-Travel-Planner/1.0 (https://github.com/theshayneb/travel-planner)",
					"Accept-Language": moment.locale() || "en",
				},
			});
			return parseResults(response.json);
		};
	}

	private async stored(id: string): Promise<TravelItem | undefined> {
		return (await this.host.vault.read(this.trip)).items.find(i => i.id === id);
	}

	private async edit(id: string): Promise<void> {
		const item = await this.stored(id);
		if (!item) return void new Notice("That entry changed on another device. The planner has been refreshed.");
		new ActivityModal(this.app, {
			item,
			tripDays: this.days,
			lookup: item.source === "inline" ? this.lookup() : undefined,
			onSubmit: next => this.write(d => replaceItem(d, id, next)),
		}).open();
	}

	private async remove(item: DisplayItem): Promise<void> {
		const visit = item.origin === "visit";
		const ok = await confirm(
			this.app,
			visit ? "Remove from trip?" : "Delete activity?",
			visit ? `${item.name} will be removed from this trip's itinerary. The note itself is not changed.` : `${item.name} will be deleted from this trip.`,
			visit ? "Remove" : "Delete",
		);
		if (!ok) return;
		try {
			await this.write(d => removeItem(d, item.id));
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e));
		}
	}

	private async convert(id: string): Promise<void> {
		const item = await this.stored(id);
		if (!item) return;
		const ok = await confirm(this.app, "Convert to note?", `A new note will be created for ${item.name}, linked to this trip, and the activity will keep its place in the itinerary.`, "Convert");
		if (!ok) return;
		try {
			const note = await this.host.vault.convertToNote(this.trip, item);
			this.refreshSoon();
			new Notice(`Created ${note.path}`);
		} catch (e) {
			new Notice(`Could not convert: ${e instanceof Error ? e.message : String(e)}`, 8000);
		}
	}
}

/** The trip map is drawn at this size and scaled to its card. */
const MAP_W = 640;
const MAP_H = 320;

/** Rain chance worth showing, in %. */
const RAIN_MIN = 5;

function formatTime(hhmm: string): string {
	return moment(hhmm, "HH:mm").format("h:mm A");
}
