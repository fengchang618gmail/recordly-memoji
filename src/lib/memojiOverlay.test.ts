import { expect, it } from "vitest";
import { normalizeProjectEditor } from "@/components/video-editor/projectPersistence";
import {
	getWebcamOverlayPosition,
	getWebcamPositionFromPixels,
} from "@/components/video-editor/webcamOverlay";
import {
	getMemojiCropRegion,
	getMemojiWebcamSettings,
	normalizeMemojiOverlay,
} from "./memojiOverlay";

it("keeps the complete iPhone head region in a square source crop", () => {
	const crop = getMemojiCropRegion(590, 1280);
	expect(crop.width * 590).toBeCloseTo(crop.height * 1280);
	expect(crop.y * 1280).toBeCloseTo(166, 0);
	expect(() => getMemojiCropRegion(0, 0)).not.toThrow();
});

it("keeps the circular mask and dragged position when restoring the project", () => {
	const position = getWebcamPositionFromPixels(320, 140, 800, 400);
	const overlay = normalizeMemojiOverlay({
		cropRegion: getMemojiCropRegion(590, 1280),
		positionX: position.x,
		positionY: position.y,
	});
	const { webcam } = normalizeProjectEditor({
		webcam: {
			...normalizeProjectEditor({}).webcam,
			...getMemojiWebcamSettings(overlay),
		},
	});
	expect(webcam.shape).toBe("circle");
	expect(webcam.positionPreset).toBe("custom");
	expect(
		getWebcamOverlayPosition({
			containerWidth: 1000,
			containerHeight: 600,
			size: 200,
			margin: 0,
			positionPreset: webcam.positionPreset,
			positionX: webcam.positionX,
			positionY: webcam.positionY,
			legacyCorner: webcam.corner,
		}),
	).toEqual({ x: 320, y: 140 });
});
