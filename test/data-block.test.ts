// @vitest-environment jsdom
import "obsidian";
import { describe, expect, it } from "vitest";
import { renderDataBlock } from "../src/data-block";

describe("the travel-planner-data block in Reading view and Live Preview", () => {
	it("draws nothing when the data is valid", () => {
		const el = document.createElement("div");
		renderDataBlock('{"version":1,"items":[{"id":"a","source":"inline","kind":"place","category":"food","name":"Lunch"}]}\n', el);
		expect(el.textContent).toBe("");
		expect(el.classList.contains("htp-data-hidden")).toBe(true);
	});

	it("still shows the error when the data is damaged", () => {
		const el = document.createElement("div");
		renderDataBlock('{"version":1,"items":[{"id":"a"},{"id":"a"}]', el);
		expect(el.classList.contains("htp-data-hidden")).toBe(false);
		expect(el.textContent).toMatch(/^Travel planner data: .*No changes were made\.$/);
	});
});
