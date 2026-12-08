import { describe, expect, it } from "vitest";

import { clampHudOffsetToViewport, getHudDragOffset } from "./hudViewportBounds";

describe("clampHudOffsetToViewport", () => {
	it("moves a dragged HUD back onscreen after the recording window becomes compact", () => {
		expect(
			clampHudOffsetToViewport(
				{ x: -463, y: -710 },
				{ left: -244, top: -656, right: 179, bottom: -586 },
				{ width: 860, height: 160 },
			),
		).toEqual({ x: -219, y: -54 });
	});

	it("leaves an already visible HUD unchanged", () => {
		expect(
			clampHudOffsetToViewport(
				{ x: 12, y: -8 },
				{ left: 218, top: 54, right: 641, bottom: 124 },
				{ width: 860, height: 160 },
			),
		).toEqual({ x: 12, y: -8 });
	});

	it("clamps the right and bottom edges after a viewport shrink", () => {
		expect(
			clampHudOffsetToViewport(
				{ x: 500, y: 200 },
				{ left: 700, top: 140, right: 1120, bottom: 210 },
				{ width: 860, height: 160 },
			),
		).toEqual({ x: 240, y: 150 });
	});
});

describe("getHudDragOffset", () => {
	const initialBounds = { left: 100, top: 100, right: 200, bottom: 140 };
	const viewport = { width: 500, height: 400 };
	const startPointer = { x: 110, y: 110 };

	it("moves an overlay with the pointer and keeps it inside the viewport", () => {
		expect(
			getHudDragOffset({
				originOffset: { x: 0, y: 0 },
				initialBounds,
				startPointer,
				currentPointer: { x: 480, y: 380 },
				viewport,
			}),
		).toEqual({ x: 300, y: 260 });
	});

	it("keeps the dragged overlay inside the top and left edges", () => {
		expect(
			getHudDragOffset({
				originOffset: { x: 12, y: -8 },
				initialBounds,
				startPointer,
				currentPointer: { x: -500, y: -500 },
				viewport,
			}),
		).toEqual({ x: -88, y: -108 });
	});

	it("preserves an existing offset while applying relative movement", () => {
		expect(
			getHudDragOffset({
				originOffset: { x: 30, y: -15 },
				initialBounds,
				startPointer,
				currentPointer: { x: 130, y: 60 },
				viewport,
			}),
		).toEqual({ x: 50, y: -65 });
	});
});
