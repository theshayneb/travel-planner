/**
 * Fetches map tiles through Obsidian (so requests identify the plugin, as OpenStreetMap's tile policy asks, and work
 * the same on Android) and hands back local object URLs for <img>. Each tile is fetched once per session.
 */
import { requestUrl } from "obsidian";

const USER_AGENT = "Obsidian-Travel-Planner/1.0 (https://github.com/theshayneb/travel-planner)";
const cache = new Map<string, Promise<string | null>>();

export function loadTile(url: string): Promise<string | null> {
	let job = cache.get(url);
	if (!job) {
		job = requestUrl({ url, headers: { "User-Agent": USER_AGENT } })
			.then(res => {
				if (!(res.arrayBuffer instanceof ArrayBuffer) || res.status >= 400) return null;
				const type = res.headers?.["content-type"] ?? "image/png";
				return URL.createObjectURL(new Blob([res.arrayBuffer], { type }));
			})
			.catch(() => null);
		cache.set(url, job);
		// A failed tile may be retried on the next redraw (e.g. back online).
		void job.then(src => {
			if (!src) cache.delete(url);
		});
	}
	return job;
}
