// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { App, TFile } from "obsidian";
import { occurrences } from "../src/notes";
import { DEFAULT_SETTINGS } from "../src/settings-model";
import { TripVault } from "../src/vault";

const s = DEFAULT_SETTINGS;
const TRIP = ["2026-11-25", "2026-12-05"] as const;

describe("when a place shows on a trip: planned Date or recorded Visits", () => {
	it("shows on a recorded visit inside the trip, ignoring visits from earlier trips", () => {
		const fm = { tags: ["place", "food"], Visits: ["2026-03-14 12:10", "2026-11-28 17:42"] };
		expect(occurrences(fm, "place", s, ...TRIP)).toEqual([{ date: "2026-11-28", time: "17:42", planned: false }]);
	});

	it("shows on a planned Date inside the trip", () => {
		expect(occurrences({ Date: "2026-11-30T19:00:00" }, "place", s, ...TRIP)).toEqual([{ date: "2026-11-30", time: "19:00", planned: true }]);
	});

	it("shows once per visit when visited more than once on the same trip", () => {
		const fm = { Date: "2026-12-04", Visits: ["2026-11-26 09:00", "2026-11-28 17:42"] };
		expect(occurrences(fm, "place", s, ...TRIP).map(o => o.date)).toEqual(["2026-11-26", "2026-11-28", "2026-12-04"]);
	});

	it("keeps one card when the planned date and a visit are the same day, at the visit's time", () => {
		const fm = { Date: "2026-11-28T19:00:00", Visits: ["2026-11-28 17:42"] };
		expect(occurrences(fm, "place", s, ...TRIP)).toEqual([{ date: "2026-11-28", time: "17:42", planned: false }]);
	});

	it("counts the trip's first and last days", () => {
		const fm = { Visits: ["2026-11-25 08:00", "2026-12-05 20:00", "2026-12-06 10:00"] };
		expect(occurrences(fm, "place", s, ...TRIP).map(o => o.date)).toEqual(["2026-11-25", "2026-12-05"]);
	});

	it("goes to Ideas when nothing falls inside this trip, even with dates from other trips", () => {
		const fm = { Date: "2026-03-14", Visits: ["2026-03-14 12:10"] };
		expect(occurrences(fm, "place", s, ...TRIP)).toEqual([{ planned: false }]);
		expect(occurrences({}, "place", s, ...TRIP)).toEqual([{ planned: false }]);
	});

	it("reads a single visit written as one value", () => {
		expect(occurrences({ Visits: "2026-11-28 17:42" }, "place", s, ...TRIP)[0]).toMatchObject({ date: "2026-11-28", time: "17:42" });
	});

	it("leaves events on their Date, as before", () => {
		const fm = { Date: "2026-11-24T21:00:00", Visits: ["2026-11-28 17:42"] };
		expect(occurrences(fm, "event", s, ...TRIP)).toEqual([{ date: "2026-11-24", time: "21:00", planned: true }]);
	});

	it("uses only Date when the trip has no dates", () => {
		expect(occurrences({ Date: "2026-03-14", Visits: ["2026-11-28 17:42"] }, "place", s)).toEqual([{ date: "2026-03-14", time: undefined, planned: true }]);
	});
});

describe("linked notes in a trip", () => {
	it("shows a place on each visit day of this trip and an event on its Date", () => {
		const note = (path: string) => ({ path, basename: path.replace(/^.*\//, "").replace(/\.md$/, ""), extension: "md", parent: { path: "" } }) as unknown as TFile;
		const trip = note("Trips/Reno.md");
		const place = note("Places/Louis' Basque Corner.md");
		const flight = note("Events/JFK to RNO (2026-11-25).md");
		const fm: Record<string, Record<string, unknown>> = {
			[trip.path]: { tags: ["travel"], Date: "2026-11-25", End_Date: "2026-12-05" },
			[place.path]: { tags: ["place", "food"], End_Date: "2026-03-14", Visits: ["2025-06-02 18:30", "2026-11-28 17:42", "2026-12-02 12:15"] },
			[flight.path]: { tags: ["event", "accomodations"], Date: "2026-11-25T09:30:00", End_Date: "2026-11-25T18:30:00" },
		};
		const app = {
			vault: { getMarkdownFiles: () => [trip, place, flight] },
			metadataCache: {
				resolvedLinks: { [place.path]: { [trip.path]: 1 }, [flight.path]: { [trip.path]: 1 } },
				getFileCache: (f: TFile) => ({ frontmatter: fm[f.path] }),
			},
		} as unknown as App;
		const items = new TripVault(app, () => DEFAULT_SETTINGS).linkedNotes(trip);
		expect(items.map(i => [i.name, i.date, i.time, i.endTime])).toEqual([
			["Louis' Basque Corner", "2026-11-28", "17:42", undefined],
			["Louis' Basque Corner", "2026-12-02", "12:15", undefined],
			["JFK to RNO", "2026-11-25", "09:30", "18:30"],
		]);
		expect(new Set(items.map(i => i.id)).size).toBe(3);
	});
});
