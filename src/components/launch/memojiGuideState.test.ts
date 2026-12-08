import { describe, expect, it } from "vitest";
import { getMemojiGuideStep } from "./memojiGuideState";

describe("Memoji first-run guide", () => {
	it("keeps setup on permissions until both recording permissions are ready", () => {
		for (const permission of [
			"checking",
			"screen",
			"accessibility",
			"restart-screen",
			"restart-accessibility",
			"error",
		] as const) {
			expect(
				getMemojiGuideStep({ permission, memojiReady: true, sourceSelected: true }),
			).toBe(0);
		}
	});

	it("advances through iPhone, source, and record steps", () => {
		expect(
			getMemojiGuideStep({ permission: "ready", memojiReady: false, sourceSelected: false }),
		).toBe(1);
		expect(
			getMemojiGuideStep({ permission: "ready", memojiReady: true, sourceSelected: false }),
		).toBe(2);
		expect(
			getMemojiGuideStep({ permission: "ready", memojiReady: true, sourceSelected: true }),
		).toBe(3);
	});
});
