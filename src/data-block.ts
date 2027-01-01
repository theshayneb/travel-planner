/**
 * How the Trip note's `travel-planner-data` block looks in Reading view and Live Preview: not at all when it's valid
 * (it's only the planner's storage; Source mode still shows it), and as an error when it's damaged so it gets fixed.
 */
import { DATA_LANG, extract } from "./storage";

export function renderDataBlock(source: string, el: HTMLElement): void {
	try {
		extract("```" + DATA_LANG + "\n" + source.replace(/\n$/, "") + "\n```");
		el.addClass("htp-data-hidden");
	} catch (e) {
		el.createDiv({ cls: "htp-data-chip htp-data-chip--error", text: `Travel planner data: ${e instanceof Error ? e.message : String(e)}` });
	}
}
