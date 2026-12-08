import type { CropRegion, WebcamOverlaySettings } from "@/components/video-editor/types";

export const MEMOJI_OVERLAY_SIZE = 20;
export const DEFAULT_MEMOJI_POSITION = { x: 1, y: 1 };

export type MemojiOverlay = {
	cropRegion: CropRegion;
	positionX: number;
	positionY: number;
};

// The Messages Memoji stage is above the middle of the portrait iPhone screen.
export function getMemojiCropRegion(width = 590, height = 1280): CropRegion {
	if (!(width > 0 && height > 0)) return getMemojiCropRegion();
	const size = Math.min(width, height);
	const cropWidth = size / width;
	const cropHeight = size / height;
	return {
		x: (1 - cropWidth) / 2,
		y: Math.min(Math.max(0, 0.36 - cropHeight / 2), 1 - cropHeight),
		width: cropWidth,
		height: cropHeight,
	};
}

export function normalizeMemojiOverlay(value?: MemojiOverlay): MemojiOverlay | undefined {
	if (!value || !value.cropRegion) return undefined;
	const { x, y, width, height } = value.cropRegion;
	const { positionX, positionY } = value;
	if (
		![x, y, width, height, positionX, positionY].every(Number.isFinite) ||
		x < 0 ||
		y < 0 ||
		width <= 0 ||
		height <= 0 ||
		x + width > 1.000001 ||
		y + height > 1.000001
	)
		return undefined;
	return {
		cropRegion: { x, y, width, height },
		positionX: Math.max(0, Math.min(1, positionX)),
		positionY: Math.max(0, Math.min(1, positionY)),
	};
}

export function getMemojiWebcamSettings(overlay?: MemojiOverlay): Partial<WebcamOverlaySettings> {
	if (!overlay) return {};
	return {
		...overlay,
		shape: "circle",
		positionPreset: "custom",
		mirror: false,
		size: MEMOJI_OVERLAY_SIZE,
		width: MEMOJI_OVERLAY_SIZE,
		height: MEMOJI_OVERLAY_SIZE,
		roundness: 100,
		reactToZoom: false,
	};
}
