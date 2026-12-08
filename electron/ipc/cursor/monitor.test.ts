import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	app: { getPath: () => "/tmp" },
	BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("../paths/binaries", () => ({
	ensureNativeCursorMonitorBinary: vi.fn(),
	getCursorMonitorExePath: vi.fn(),
}));
vi.mock("../utils", () => ({
	getTelemetryPathForVideo: () => "/tmp/cursor.json",
	getScreen: () => ({
		getCursorScreenPoint: () => ({ x: 400, y: 300 }),
		getPrimaryDisplay: () => ({ scaleFactor: 1 }),
		getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 1000, height: 1000 } }),
		getAllDisplays: () => [],
	}),
}));

import { buildInteractionZoomSuggestions } from "../../../src/components/video-editor/timeline/zoomSuggestionUtils";
import {
	activeCursorSamples,
	setActiveCursorSamples,
	setCursorCaptureStartTimeMs,
	setIsCursorCaptureActive,
	setLastLeftClick,
	setNativeCursorMonitorOutputBuffer,
} from "../state";
import { handleCursorMonitorStdout } from "./monitor";
import { pauseCursorCapture, resetCursorCaptureClock, resumeCursorCapture } from "./telemetry";

describe("native mouse events to auto zoom", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(10_000);
		setCursorCaptureStartTimeMs(9_000);
		setActiveCursorSamples([]);
		setIsCursorCaptureActive(true);
		setLastLeftClick(null);
		setNativeCursorMonitorOutputBuffer("");
		resetCursorCaptureClock();
	});
	afterEach(() => {
		setIsCursorCaptureActive(false);
		resetCursorCaptureClock();
		vi.useRealTimers();
	});

	it("reassembles split output and generates a zoom at the recorded click position", () => {
		handleCursorMonitorStdout(Buffer.from("STATE:pointer\nINTERACTION:mouse"));
		expect(activeCursorSamples).toEqual([]);
		handleCursorMonitorStdout(Buffer.from("down:1\nINTERACTION:mouseup:1\n"));
		expect(activeCursorSamples.map((s) => s.interactionType)).toEqual(["click", "mouseup"]);
		expect(
			buildInteractionZoomSuggestions({
				cursorTelemetry: activeCursorSamples,
				totalMs: 10_000,
				defaultDurationMs: 1000,
			}),
		).toEqual({
			status: "ok",
			suggestions: [{ start: 500, end: 1500, focus: { cx: 0.4, cy: 0.3 } }],
		});
	});

	it("retains double, right and middle clicks", () => {
		handleCursorMonitorStdout(Buffer.from("INTERACTION:mousedown:1\n"));
		vi.advanceTimersByTime(150);
		handleCursorMonitorStdout(
			Buffer.from(
				"INTERACTION:mousedown:1\nINTERACTION:mousedown:2\nINTERACTION:mousedown:3\n",
			),
		);
		expect(activeCursorSamples.map((s) => s.interactionType)).toEqual([
			"click",
			"double-click",
			"right-click",
			"middle-click",
		]);
	});

	it("ignores paused and stopped clicks and subtracts the pause from resumed timestamps", () => {
		pauseCursorCapture(10_000);
		handleCursorMonitorStdout(Buffer.from("INTERACTION:mousedown:1\n"));
		expect(activeCursorSamples).toEqual([]);
		vi.advanceTimersByTime(2000);
		resumeCursorCapture(12_000);
		vi.advanceTimersByTime(500);
		handleCursorMonitorStdout(Buffer.from("INTERACTION:mousedown:1\n"));
		expect(activeCursorSamples[0].timeMs).toBe(1500);
		setIsCursorCaptureActive(false);
		handleCursorMonitorStdout(Buffer.from("INTERACTION:mousedown:2\n"));
		expect(activeCursorSamples).toHaveLength(1);
	});
});
