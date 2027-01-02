/** Everything that touches the vault. Writes only ever go through `vault.process` on the Trip's data block. */
import { App, normalizePath, TFile } from "obsidian";
import { localDate, nextTrip } from "./itinerary";
import { DisplayItem, TravelData, TravelItem } from "./model";
import { Frontmatter, isTrip, itemFromNote, noteKind, occurrences, splitDateTime, splitList, firstLinkTarget } from "./notes";
import { isOutfitNote, NoteInfo, OutfitConfig } from "./outfits";
import { NoteMatch } from "./search";
import { PlannerSettings } from "./settings-model";
import { extract, forgetPath, renamePath, update } from "./storage";

export class TripVault {
	constructor(
		private readonly app: App,
		private readonly settings: () => PlannerSettings,
		/** How long to let Obsidian Sync deliver other changes before acting on a rename. */
		private readonly settleMs = 5000,
		/** How long to wait before treating a deleted note as gone for good (Sync renames, restores from trash). */
		private readonly deleteSettleMs = 30000,
	) {}

	frontmatter(file: TFile): Frontmatter | undefined {
		return this.app.metadataCache.getFileCache(file)?.frontmatter;
	}

	isTrip(file: TFile): boolean {
		return isTrip(this.frontmatter(file), this.settings());
	}

	trips(): TFile[] {
		return this.app.vault.getMarkdownFiles().filter(f => this.isTrip(f));
	}

	/** The trip under way today, else the next one to start. */
	nextTrip(): TFile | null {
		const s = this.settings();
		const trips = this.trips();
		const path = nextTrip(trips.map(f => {
			const fm = this.frontmatter(f) ?? {};
			return { path: f.path, start: splitDateTime(fm[s.props.date]).date, end: splitDateTime(fm[s.props.endDate]).date };
		}), localDate(new Date()));
		return trips.find(f => f.path === path) ?? null;
	}

	private excluded(file: TFile): boolean {
		const folders = splitList(this.settings().excludeFolders);
		const parts = file.path.toLowerCase().split("/").slice(0, -1);
		return folders.some(f => parts.includes(f));
	}

	/** Place/Event notes eligible for itineraries (tagged place or event, outside excluded folders). */
	candidateNotes(): TFile[] {
		const s = this.settings();
		return this.app.vault.getMarkdownFiles().filter(f => !this.excluded(f) && !this.isTrip(f) && noteKind(this.frontmatter(f), s) !== null);
	}

	/** Outfit, make-up, locket… notes (anything the outfit cards may show), with their picture. */
	outfitNotes(cfg: OutfitConfig): NoteInfo[] {
		const s = this.settings();
		const out: NoteInfo[] = [];
		for (const f of this.app.vault.getMarkdownFiles()) {
			if (this.excluded(f)) continue;
			const fm = this.frontmatter(f);
			if (!fm || !isOutfitNote(fm, cfg)) continue;
			out.push({ path: f.path, name: f.basename, fm, image: this.imageSrc(fm[s.props.image], f.path) ?? this.firstEmbeddedImage(f) });
		}
		return out;
	}

	private firstEmbeddedImage(file: TFile): string | undefined {
		const embed = this.app.metadataCache.getFileCache(file)?.embeds?.find(e => /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i.test(e.link.split("|")[0]));
		return embed ? this.imageSrc(embed.link, file.path) : undefined;
	}

	/** Place/Event notes as search entries for the add form. */
	noteMatches(): NoteMatch[] {
		const s = this.settings();
		return this.candidateNotes().map(f => {
			const fm = this.frontmatter(f) ?? {};
			const item = itemFromNote(f.path, f.basename, fm, noteKind(fm, s) ?? "place", s);
			return { path: f.path, name: item.name, kind: item.kind, category: item.category, folder: f.parent?.path === "/" ? "" : f.parent?.path ?? "" };
		});
	}

	/** Permanent details of a Place/Event note, or null if it no longer exists. */
	noteDetails(path: string): DisplayItem | null {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return null;
		const fm = this.frontmatter(file) ?? {};
		const s = this.settings();
		const item = itemFromNote(file.path, file.basename, fm, noteKind(fm, s) ?? "place", s);
		item.imageSrc = this.imageSrc(fm[s.props.image], file.path);
		return item;
	}

	/**
	 * Legacy Place/Event notes linked to the Trip, the same way Embeds.base finds them (`file.hasLink(this.file)`):
	 * any resolved link from the note to the Trip, in Projects or anywhere else.
	 */
	linkedNotes(trip: TFile): DisplayItem[] {
		const out: DisplayItem[] = [];
		const resolved = this.app.metadataCache.resolvedLinks;
		const s = this.settings();
		const tripFm = this.frontmatter(trip) ?? {};
		const start = splitDateTime(tripFm[s.props.date]).date;
		const end = splitDateTime(tripFm[s.props.endDate]).date;
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (file.path === trip.path || this.excluded(file)) continue;
			if (!resolved[file.path]?.[trip.path] && !this.frontmatterLinksTo(file, trip)) continue;
			const fm = this.frontmatter(file);
			const kind = noteKind(fm, s);
			if (!fm || !kind) continue;
			const item = itemFromNote(file.path, file.basename, fm, kind, s);
			item.imageSrc = this.imageSrc(fm[s.props.image], file.path);
			// One card per day the note falls on during this trip (a place can have several visits).
			for (const o of occurrences(fm, kind, s, start, end)) {
				out.push({
					...item,
					id: o.date ? `${item.id}#${o.date}` : item.id,
					date: o.date,
					time: o.time,
					endDate: o.planned ? item.endDate : undefined,
					endTime: o.planned ? item.endTime : undefined,
				});
			}
		}
		return out;
	}

	private frontmatterLinksTo(file: TFile, trip: TFile): boolean {
		const links = this.app.metadataCache.getFileCache(file)?.frontmatterLinks ?? [];
		return links.some(l => this.app.metadataCache.getFirstLinkpathDest(l.link, file.path)?.path === trip.path);
	}

	private imageSrc(value: unknown, sourcePath: string): string | undefined {
		const target = firstLinkTarget(value);
		if (!target) return undefined;
		if (/^https?:\/\//i.test(target)) return target;
		const file = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
		return file ? this.app.vault.getResourcePath(file) : undefined;
	}

	async read(trip: TFile): Promise<TravelData> {
		return extract(await this.app.vault.cachedRead(trip));
	}

	/** Atomic read-modify-write of the Trip's data block only. Throws (and writes nothing) on damaged data. */
	async change(trip: TFile, fn: (data: TravelData) => TravelData): Promise<void> {
		await this.app.vault.process(trip, source => update(source, fn));
	}

	/**
	 * Keeps visits pointing at a note after it is renamed or moved. Every device that sees the rename runs this
	 * (including when Sync brings a rename made elsewhere), so it waits for Sync to deliver the trip notes too, then
	 * re-reads each one from disk and writes only if it still refers to the old path. A trip another device already
	 * updated is left alone, so devices don't make the same edit twice.
	 */
	async onRename(file: TFile, oldPath: string): Promise<void> {
		if (file.extension !== "md") return;
		if (this.settleMs > 0) await new Promise<void>(resolve => window.setTimeout(resolve, this.settleMs));
		// Deleted while waiting: nothing to point visits at.
		if (!this.app.vault.getFileByPath(file.path)) return;
		const needle = JSON.stringify(oldPath);
		for (const trip of this.trips()) {
			const text = await this.app.vault.read(trip);
			if (!text.includes(needle)) continue;
			await this.app.vault.process(trip, source => {
				let next: TravelData | null = null;
				const out = update(source, data => {
					next = renamePath(data, oldPath, file.path);
					return next ?? data;
				});
				return next ? out : source;
			});
		}
	}

	/**
	 * Removes visits to a note that was deleted. Like renames, every device may run this, so it waits 30 seconds, checks
	 * the note is still gone (a rename can arrive as a delete followed by a new file, and a trashed note can come back),
	 * then re-reads each trip from disk and only writes those that still refer to it.
	 */
	async onDelete(path: string): Promise<void> {
		if (!path.endsWith(".md")) return;
		if (this.deleteSettleMs > 0) await new Promise<void>(resolve => window.setTimeout(resolve, this.deleteSettleMs));
		if (this.app.vault.getAbstractFileByPath(path)) return;
		const needle = JSON.stringify(path);
		for (const trip of this.trips()) {
			const text = await this.app.vault.read(trip);
			if (!text.includes(needle)) continue;
			await this.app.vault.process(trip, source => {
				let next: TravelData | null = null;
				const out = update(source, data => {
					next = forgetPath(data, path);
					return next ?? data;
				});
				return next ? out : source;
			});
		}
	}

	/**
	 * Turns an inline entry into a standalone note using the vault's property names, then replaces the inline data
	 * with a visit to that note. The note is created first: if updating the Trip fails, the inline entry is untouched.
	 */
	async convertToNote(trip: TFile, item: TravelItem): Promise<TFile> {
		const s = this.settings();
		const p = s.props;
		const folder = normalizePath(s.newNoteFolder.trim() || trip.parent?.path || "/");
		const safe = item.name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "Untitled place";
		const path = this.freePath(folder, safe);
		let body = "";
		if (s.newNoteTemplate.trim()) {
			const template = this.app.vault.getFileByPath(normalizePath(s.newNoteTemplate.trim().replace(/(\.md)?$/, ".md")));
			if (template) body = await this.app.vault.read(template);
		}
		if (folder !== "/" && !this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
		const note = await this.app.vault.create(path, body);
		await this.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			const tags = yamlList(fm.tags);
			for (const t of [item.kind === "event" ? s.eventTag : s.placeTag, item.category]) {
				if (t && !tags.map(x => x.toLowerCase()).includes(t.toLowerCase())) tags.push(t);
			}
			fm.tags = tags;
			const projects = yamlList(fm[p.projects]);
			const link = `[[${this.app.metadataCache.fileToLinktext(trip, note.path, true)}]]`;
			if (!projects.includes(link)) projects.push(link);
			fm[p.projects] = projects;
			if (item.date) fm[p.date] = item.time ? `${item.date}T${item.time}:00` : item.date;
			if (item.endDate || item.endTime) {
				const endDay = item.endDate ?? item.date;
				if (endDay) fm[p.endDate] = item.endTime ? `${endDay}T${item.endTime}:00` : endDay;
			}
			const copy: [string, string | undefined][] = [
				[p.address, item.address], [p.coords, item.coords], [p.website, item.website], [p.phone, item.phone], [p.menu, item.menu],
				[p.hours, item.hours], [p.notes, item.notes],
			];
			for (const [key, value] of copy) if (value && key) fm[key] = value;
		});
		await this.change(trip, data => {
			const index = data.items.findIndex(i => i.id === item.id);
			if (index < 0) throw new Error("The entry changed before it could be converted. The new note was kept.");
			const visit: TravelItem = { id: item.id, source: "note", kind: item.kind, category: item.category, name: note.basename, path: note.path };
			for (const key of ["date", "time", "endDate", "endTime", "confirmation", "tickets", "reservation"] as const) {
				if (item[key]) visit[key] = item[key];
			}
			const items = [...data.items];
			items[index] = visit;
			return { ...data, items };
		});
		return note;
	}

	/** Fills in a note's empty properties (address, Geolink, website…) from a found place; never overwrites. */
	async fillMissing(path: string, details: Partial<TravelItem>): Promise<void> {
		const note = this.app.vault.getFileByPath(path);
		if (!note) return;
		const p = this.settings().props;
		const pairs: [string, unknown][] = [
			[p.address, details.address], [p.coords, details.coords], [p.website, details.website], [p.phone, details.phone], [p.hours, details.hours],
		];
		if (!pairs.some(([key, v]) => key && typeof v === "string" && v)) return;
		await this.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			for (const [key, value] of pairs) {
				const empty = fm[key] === undefined || fm[key] === null || (typeof fm[key] === "string" && !(fm[key]).trim());
				if (key && typeof value === "string" && value && empty) fm[key] = value;
			}
		});
	}

	private freePath(folder: string, name: string): string {
		const base = folder === "/" ? "" : `${folder}/`;
		let path = normalizePath(`${base}${name}.md`);
		for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${base}${name} ${n}.md`);
		return path;
	}
}

function yamlList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map(String);
	if (typeof value === "string" && value.trim()) return [value];
	return [];
}
