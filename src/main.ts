import { App, Editor, FuzzySuggestModal, ItemView, MarkdownRenderChild, MarkdownView, Notice, Plugin, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { Planner, PlannerHost } from "./planner";
import { mergeSettings, patchSettings, PlannerSettings, SettingsPatch } from "./settings-model";
import { PlannerSettingTab } from "./settings-tab";
import { DATA_LANG, extract } from "./storage";
import { ALL_TABS, linkPath, parseBlock, TabId } from "./tabs";
import { plannerBlockChanges } from "./template";
import { TripVault } from "./vault";
import { isOutfitNote, parseExtras } from "./outfits";
import { WeatherService } from "./weather-service";

export const VIEW_TYPE = "hybrid-travel-planner-view";
export const BLOCK_LANG = "travel-planner";

export default class TravelPlannerPlugin extends Plugin implements PlannerHost {
	config!: PlannerSettings;
	vault!: TripVault;
	weather!: WeatherService;
	readonly tabMemory = new Map<string, TabId>();
	private readonly planners = new Set<Planner>();
	/** Saves run one after another, each on top of the previous one. */
	private saving: Promise<void> = Promise.resolve();

	async onload(): Promise<void> {
		this.config = mergeSettings(await this.loadData());
		this.vault = new TripVault(this.app, () => this.config);
		this.weather = new WeatherService(this.app);

		this.registerView(VIEW_TYPE, leaf => new PlannerView(leaf, this));
		this.addSettingTab(new PlannerSettingTab(this.app, this));

		this.registerMarkdownCodeBlockProcessor(BLOCK_LANG, (source, el, ctx) => {
			const options = parseBlock(source);
			let trip: TFile | null;
			if (!options.trip) trip = this.app.vault.getFileByPath(ctx.sourcePath);
			else if (options.trip.toLowerCase() === "next") trip = this.vault.nextTrip();
			else trip = this.app.metadataCache.getFirstLinkpathDest(linkPath(options.trip), ctx.sourcePath);
			if (!trip) {
				const text = options.trip?.toLowerCase() === "next"
					? "No trip is under way or coming up."
					: `Trip not found: ${options.trip ?? ctx.sourcePath}`;
				el.createDiv({ cls: "htp-empty", text });
				return;
			}
			ctx.addChild(new EmbeddedPlanner(el, this, trip, options.tabs, options.full));
		});

		// The data block itself shows as a one-line summary instead of raw JSON.
		this.registerMarkdownCodeBlockProcessor(DATA_LANG, (source, el) => {
			const chip = el.createDiv({ cls: "htp-data-chip" });
			try {
				const n = extract("```" + DATA_LANG + "\n" + source.replace(/\n$/, "") + "\n```").items.length;
				chip.setText(`Travel planner data: ${n} ${n === 1 ? "entry" : "entries"}. Edit it from the planner.`);
			} catch (e) {
				chip.addClass("htp-data-chip--error");
				chip.setText(e instanceof Error ? e.message : String(e));
			}
		});

		this.addCommand({
			id: "open-planner",
			name: "Open full-screen planner for this trip",
			checkCallback: checking => {
				const file = this.activeTrip();
				if (!file) return false;
				if (!checking) void this.openFullView(file);
				return true;
			},
		});
		this.addCommand({
			id: "add-activity",
			name: "Add activity to this trip",
			// Works from any note (a Meta Bind button, the palette): the open trip, else the one trip the open note
			// links to, else it asks which trip.
			checkCallback: checking => {
				const file = this.activeTrip() ?? this.linkedTrip();
				if (!file && this.vault.trips().length === 0) return false;
				if (checking) return true;
				if (file) this.addActivity(file);
				else new TripPickerModal(this.app, this.tripChoices(), trip => this.addActivity(trip)).open();
				return true;
			},
		});
		this.addCommand({
			id: "insert-planner",
			name: "Insert planner block",
			editorCallback: (editor: Editor) => {
				editor.replaceSelection("```" + BLOCK_LANG + "\nconfirmed, ideas, outfits, past\n```\n");
			},
		});

		this.addCommand({
			id: "use-planner-in-note",
			name: "Use the planner in this note's plans tabs",
			editorCheckCallback: (checking, editor: Editor) => {
				const changes = plannerBlockChanges(editor.getValue(), BLOCK_LANG);
				if (!changes.length) return false;
				if (checking) return true;
				// One undoable edit; only the TripEvents / TripIdeas / TripEventsPast embed lines change.
				editor.transaction({
					changes: changes.map(c => ({ from: { line: c.line, ch: 0 }, to: { line: c.line, ch: editor.getLine(c.line).length }, text: c.text })),
				});
				new Notice(`Replaced ${changes.length} base ${changes.length === 1 ? "embed" : "embeds"} with the planner. Outfits is unchanged; undo to go back.`);
				return true;
			},
		});

		const refresh = (file: TFile) => {
			// An outfit picked for a day links that day's daily note, not the trip, so any outfit change redraws.
			if (this.config.outfitsUnderDays && this.isOutfitFile(file)) {
				this.refreshAll();
				return;
			}
			for (const p of this.planners) {
				if (p.trip.path === file.path || p.shown.has(file.path) || this.linksTo(file, p.trip)) p.refreshSoon();
			}
		};
		this.registerEvent(this.app.metadataCache.on("changed", file => refresh(file)));
		this.registerEvent(this.app.vault.on("delete", file => {
			if (!(file instanceof TFile)) return;
			for (const p of this.planners) if (p.shown.has(file.path)) p.refreshSoon();
			this.vault.onDelete(file.path).catch((e: unknown) => {
				new Notice(`Travel planner could not remove a deleted note from a trip: ${e instanceof Error ? e.message : String(e)}`, 8000);
			});
		}));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
			if (!(file instanceof TFile)) return;
			for (const p of this.planners) if (p.shown.has(oldPath)) p.refreshSoon();
			for (const [key, tab] of [...this.tabMemory]) {
				if (key.startsWith(`${oldPath}|`)) this.tabMemory.set(`${file.path}${key.slice(oldPath.length)}`, tab);
			}
			this.vault.onRename(file, oldPath).catch((e: unknown) => {
				new Notice(`Travel planner could not update a renamed note in a trip: ${e instanceof Error ? e.message : String(e)}`, 8000);
			});
		}));
		// Today's activities move to Past at midnight without reopening the note.
		this.registerInterval(window.setInterval(() => this.refreshAllIfNewDay(), 60_000));
	}

	private lastDay = new Date().toDateString();
	private refreshAllIfNewDay(): void {
		const day = new Date().toDateString();
		if (day === this.lastDay) return;
		this.lastDay = day;
		for (const p of this.planners) p.refreshSoon();
	}

	private isOutfitFile(file: TFile): boolean {
		const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
		return isOutfitNote(fm, { outfitTag: this.config.outfitTag, datesProp: this.config.props.dates, typeProp: this.config.props.subType, extras: parseExtras(this.config.outfitExtras) });
	}

	private linksTo(file: TFile, trip: TFile): boolean {
		const cache = this.app.metadataCache.getFileCache(file);
		const links = [...(cache?.links ?? []), ...(cache?.frontmatterLinks ?? [])];
		return links.some(l => this.app.metadataCache.getFirstLinkpathDest(l.link, file.path)?.path === trip.path);
	}

	registerPlanner(p: Planner): void {
		this.planners.add(p);
	}

	unregisterPlanner(p: Planner): void {
		this.planners.delete(p);
	}

	getSettings(): PlannerSettings {
		return this.config;
	}

	refreshAll(): void {
		for (const p of this.planners) p.refreshSoon();
	}

	/** The trip note that's open, else the trip of a planner embedded in the open note (e.g. a dashboard). */
	private activeTrip(): TFile | null {
		const markdown = this.app.workspace.getActiveViewOfType(MarkdownView);
		const file = markdown?.file ?? this.app.workspace.getActiveViewOfType(PlannerView)?.trip ?? null;
		if (file && this.vault.isTrip(file)) return file;
		if (!markdown) return null;
		const embedded = [...this.planners].find(p => markdown.containerEl.contains(p.el));
		return embedded?.trip ?? null;
	}

	/** The only trip the open note links to, if it links to exactly one. */
	private linkedTrip(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		if (!file) return null;
		const links = Object.keys(this.app.metadataCache.resolvedLinks[file.path] ?? {});
		const trips = links
			.map(path => this.app.vault.getFileByPath(path))
			.filter((f): f is TFile => f !== null && f.extension === "md" && this.vault.isTrip(f));
		return trips.length === 1 ? (trips[0] ?? null) : null;
	}

	/** Trips to pick from: the current or next trip first, then the rest by name. */
	private tripChoices(): TFile[] {
		const next = this.vault.nextTrip();
		const rest = this.vault.trips().filter(t => t.path !== next?.path).sort((a, b) => a.basename.localeCompare(b.basename));
		return next ? [next, ...rest] : rest;
	}

	private addActivity(trip: TFile): void {
		const planner = [...this.planners].find(p => p.trip.path === trip.path);
		if (planner) {
			planner.add(undefined);
			return;
		}
		const holder = new Planner(this, createDiv(), trip, { tabs: ["confirmed"], header: false });
		holder.add(undefined);
	}

	openFullView(trip: TFile): void {
		void (async () => {
			const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE).find(l => l.view instanceof PlannerView && l.view.trip?.path === trip.path);
			const leaf = existing ?? this.app.workspace.getLeaf("tab");
			if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { file: trip.path } });
			await this.app.workspace.revealLeaf(leaf);
		})();
	}

	/**
	 * Saves one change on top of the data.json on disk (which Sync may have updated from another device), so settings
	 * this device didn't touch are never written back from a stale in-memory copy.
	 */
	saveSettings(patch: SettingsPatch): Promise<void> {
		this.saving = this.saving.then(async () => {
			const next = patchSettings(await this.loadData(), patch);
			await this.saveData(next);
			this.config = mergeSettings(next);
			this.refreshAll();
		}).catch((e: unknown) => {
			new Notice(`Travel planner could not save settings: ${e instanceof Error ? e.message : String(e)}`, 8000);
		});
		return this.saving;
	}

	/** Obsidian calls this when data.json changes on disk, e.g. when Sync brings another device's settings. */
	async onExternalSettingsChange(): Promise<void> {
		// An open settings page keeps showing what it showed; editing a field there still saves only that field.
		this.config = mergeSettings(await this.loadData());
		this.refreshAll();
	}
}

class EmbeddedPlanner extends MarkdownRenderChild {
	private planner: Planner;

	constructor(el: HTMLElement, private readonly plugin: TravelPlannerPlugin, trip: TFile, tabs: TabId[], full: boolean) {
		super(el);
		this.planner = new Planner(plugin, el.createDiv(), trip, { tabs, header: full, padded: false });
	}

	onload(): void {
		this.addChild(this.planner);
		this.plugin.registerPlanner(this.planner);
		void this.planner.render();
	}

	onunload(): void {
		this.plugin.unregisterPlanner(this.planner);
	}
}

class PlannerView extends ItemView {
	trip: TFile | null = null;
	private planner: Planner | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: TravelPlannerPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.trip ? `Plan: ${this.trip.basename}` : "Travel planner";
	}

	getIcon(): string {
		return "plane";
	}

	getState(): Record<string, unknown> {
		return { ...super.getState(), file: this.trip?.path };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const path = (state as { file?: unknown } | null)?.file;
		const file = typeof path === "string" ? this.app.vault.getFileByPath(path) : null;
		this.trip = file;
		this.mount();
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		this.mount();
	}

	async onClose(): Promise<void> {
		this.unmount();
	}

	private unmount(): void {
		if (!this.planner) return;
		this.plugin.unregisterPlanner(this.planner);
		this.removeChild(this.planner);
		this.planner = null;
	}

	private mount(): void {
		this.unmount();
		const el = this.contentEl;
		el.empty();
		if (!this.trip) {
			el.createDiv({ cls: "htp-empty", text: "Open a trip note and run “Open full-screen planner for this trip”." });
			return;
		}
		this.planner = new Planner(this.plugin, el.createDiv(), this.trip, { tabs: ALL_TABS, header: true });
		this.addChild(this.planner);
		this.plugin.registerPlanner(this.planner);
		void this.planner.render();
	}
}

/** Asks which trip to add an activity to. */
class TripPickerModal extends FuzzySuggestModal<TFile> {
	constructor(app: App, private readonly trips: TFile[], private readonly onPick: (trip: TFile) => void) {
		super(app);
		this.setPlaceholder("Add an activity to which trip?");
	}

	getItems(): TFile[] {
		return this.trips;
	}

	getItemText(trip: TFile): string {
		return trip.basename;
	}

	onChooseItem(trip: TFile): void {
		this.onPick(trip);
	}
}
