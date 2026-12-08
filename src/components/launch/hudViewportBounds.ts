export interface HudOffset {
	x: number;
	y: number;
}

export interface HudViewportBounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface HudViewportSize {
	width: number;
	height: number;
}

export function getHudDragOffset({
	originOffset,
	initialBounds,
	startPointer,
	currentPointer,
	viewport,
}: {
	originOffset: HudOffset;
	initialBounds: HudViewportBounds;
	startPointer: { x: number; y: number };
	currentPointer: { x: number; y: number };
	viewport: HudViewportSize;
}): HudOffset {
	const width = initialBounds.right - initialBounds.left;
	const height = initialBounds.bottom - initialBounds.top;
	const left = Math.min(
		Math.max(0, initialBounds.left + currentPointer.x - startPointer.x),
		Math.max(0, viewport.width - width),
	);
	const top = Math.min(
		Math.max(0, initialBounds.top + currentPointer.y - startPointer.y),
		Math.max(0, viewport.height - height),
	);
	return {
		x: originOffset.x + left - initialBounds.left,
		y: originOffset.y + top - initialBounds.top,
	};
}

function clampOffsetAxis(offset: number, start: number, end: number, viewportSize: number) {
	if (start < 0) {
		return offset - start;
	}

	if (end > viewportSize) {
		return offset + viewportSize - end;
	}

	return offset;
}

export function clampHudOffsetToViewport(
	offset: HudOffset,
	bounds: HudViewportBounds,
	viewport: HudViewportSize,
): HudOffset {
	return {
		x: clampOffsetAxis(offset.x, bounds.left, bounds.right, viewport.width),
		y: clampOffsetAxis(offset.y, bounds.top, bounds.bottom, viewport.height),
	};
}
