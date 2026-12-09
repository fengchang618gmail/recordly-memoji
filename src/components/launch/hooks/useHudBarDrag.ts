import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	mergeHudInteractiveBounds,
	shouldRestoreHudMousePassthroughAfterDrag,
} from "../hudMousePassthrough";
import { clampHudOffsetToViewport, getHudDragOffset } from "../hudViewportBounds";

const DEFAULT_RECORDING_HUD_OFFSET = { x: 0, y: 0 };

function isTextOrControlTarget(event: MouseEvent<HTMLElement> | PointerEvent<HTMLElement>) {
	const target = event.target instanceof Element ? event.target : null;
	if (
		target?.closest(
			'button, input, textarea, select, option, a, label, [role="button"], [contenteditable="true"]',
		)
	) {
		return true;
	}

	const doc = event.currentTarget.ownerDocument as Document & {
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
	};
	const caret = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
	if (!caret || caret.startContainer.nodeType !== Node.TEXT_NODE) return false;

	const text = caret.startContainer as Text;
	if (!text.length) return false;
	const offset = Math.min(caret.startOffset, text.length - 1);
	const character = doc.createRange();
	character.setStart(text, offset);
	character.setEnd(text, offset + 1);
	const rect = character.getBoundingClientRect();
	return (
		rect.width > 0 &&
		event.clientX >= rect.left - 1 &&
		event.clientX <= rect.right + 1 &&
		event.clientY >= rect.top - 1 &&
		event.clientY <= rect.bottom + 1
	);
}

export function useHudBarDrag({
	hudContentRef,
	hudBarRef,
	recordingWebcamPreviewContainerRef,
	storageKey,
	active = true,
}: {
	hudContentRef: RefObject<HTMLDivElement>;
	hudBarRef: RefObject<HTMLDivElement>;
	recordingWebcamPreviewContainerRef: RefObject<HTMLDivElement>;
	storageKey?: string;
	active?: boolean;
}) {
	const [recordingHudOffset, setRecordingHudOffset] = useState(() => {
		try {
			const saved = storageKey
				? JSON.parse(window.localStorage.getItem(storageKey) || "null")
				: null;
			if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y))
				return { x: Number(saved.x), y: Number(saved.y) };
		} catch {
			/* Ignore unavailable storage or obsolete position data. */
		}
		return DEFAULT_RECORDING_HUD_OFFSET;
	});
	const [isHudDragging, setIsHudDragging] = useState(false);
	const hudBarTransformRef = useRef<HTMLDivElement | null>(null);
	const recordingHudOffsetRef = useRef(recordingHudOffset);
	const hudDragStartRef = useRef<{
		pointerId: number;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
		initialLeft: number;
		initialTop: number;
		hudWidth: number;
		hudHeight: number;
	} | null>(null);
	const isHudDraggingRef = useRef(false);
	const hudDragMoveRafRef = useRef<number | null>(null);
	const hudDragPendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);

	useEffect(() => {
		recordingHudOffsetRef.current = recordingHudOffset;
		try {
			if (storageKey)
				window.localStorage.setItem(storageKey, JSON.stringify(recordingHudOffset));
		} catch {
			/* Moving the controls must work without persistent storage. */
		}
		if (!isHudDraggingRef.current && hudBarTransformRef.current) {
			hudBarTransformRef.current.style.transform = `translate3d(${recordingHudOffset.x}px, ${recordingHudOffset.y}px, 0)`;
		}
	}, [recordingHudOffset, storageKey]);

	const keepHudBarInsideViewport = useCallback(() => {
		if (isHudDraggingRef.current || !hudBarRef.current) {
			return;
		}

		const bounds = hudBarRef.current.getBoundingClientRect();
		const nextOffset = clampHudOffsetToViewport(recordingHudOffsetRef.current, bounds, {
			width: window.innerWidth,
			height: window.innerHeight,
		});
		if (
			nextOffset.x === recordingHudOffsetRef.current.x &&
			nextOffset.y === recordingHudOffsetRef.current.y
		) {
			return;
		}

		recordingHudOffsetRef.current = nextOffset;
		if (hudBarTransformRef.current) {
			hudBarTransformRef.current.style.transform = `translate3d(${nextOffset.x}px, ${nextOffset.y}px, 0)`;
		}
		setRecordingHudOffset(nextOffset);
	}, [hudBarRef]);

	useEffect(() => {
		if (!active) return;
		keepHudBarInsideViewport();
		const resizeObserver =
			typeof ResizeObserver === "undefined"
				? null
				: new ResizeObserver(keepHudBarInsideViewport);
		if (hudBarRef.current) {
			resizeObserver?.observe(hudBarRef.current);
		}
		window.addEventListener("resize", keepHudBarInsideViewport);

		return () => {
			window.removeEventListener("resize", keepHudBarInsideViewport);
			resizeObserver?.disconnect();
		};
	}, [active, hudBarRef, keepHudBarInsideViewport]);

	const handleHudBarPointerDown = useCallback(
		(event: PointerEvent<HTMLElement>) => {
			if (event.button !== 0) {
				return;
			}
			if (isTextOrControlTarget(event)) return;

			if (!hudBarRef.current) {
				return;
			}
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			isHudDraggingRef.current = true;
			setIsHudDragging(true);
			window.electronAPI?.hudOverlaySetIgnoreMouse?.(false);
			const hudRect = hudBarRef.current.getBoundingClientRect();
			hudDragStartRef.current = {
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				originX: recordingHudOffsetRef.current.x,
				originY: recordingHudOffsetRef.current.y,
				initialLeft: hudRect.left,
				initialTop: hudRect.top,
				hudWidth: hudRect.width,
				hudHeight: hudRect.height,
			};
		},
		[hudBarRef],
	);

	const handleHudBarPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
		const dragState = hudDragStartRef.current;
		if (!dragState || dragState.pointerId !== event.pointerId) {
			return;
		}

		hudDragPendingPointerRef.current = { clientX: event.clientX, clientY: event.clientY };
		if (hudDragMoveRafRef.current !== null) {
			return;
		}

		hudDragMoveRafRef.current = requestAnimationFrame(() => {
			hudDragMoveRafRef.current = null;
			const latestDragState = hudDragStartRef.current;
			const pointer = hudDragPendingPointerRef.current;
			if (!latestDragState || !pointer) {
				return;
			}

			const nextOffset = getHudDragOffset({
				originOffset: { x: latestDragState.originX, y: latestDragState.originY },
				initialBounds: {
					left: latestDragState.initialLeft,
					top: latestDragState.initialTop,
					right: latestDragState.initialLeft + latestDragState.hudWidth,
					bottom: latestDragState.initialTop + latestDragState.hudHeight,
				},
				startPointer: { x: latestDragState.startX, y: latestDragState.startY },
				currentPointer: { x: pointer.clientX, y: pointer.clientY },
				viewport: { width: window.innerWidth, height: window.innerHeight },
			});
			recordingHudOffsetRef.current = nextOffset;
			if (hudBarTransformRef.current) {
				hudBarTransformRef.current.style.transform = `translate3d(${nextOffset.x}px, ${nextOffset.y}px, 0)`;
			}
		});
	}, []);

	const handleHudBarPointerUp = useCallback(
		(event: PointerEvent<HTMLElement>) => {
			const dragState = hudDragStartRef.current;
			if (!dragState || dragState.pointerId !== event.pointerId) {
				return;
			}

			const pointer =
				event.type === "pointerup"
					? {
							clientX: event.clientX,
							clientY: event.clientY,
						}
					: hudDragPendingPointerRef.current || {
							clientX: event.clientX,
							clientY: event.clientY,
						};
			recordingHudOffsetRef.current = getHudDragOffset({
				originOffset: { x: dragState.originX, y: dragState.originY },
				initialBounds: {
					left: dragState.initialLeft,
					top: dragState.initialTop,
					right: dragState.initialLeft + dragState.hudWidth,
					bottom: dragState.initialTop + dragState.hudHeight,
				},
				startPointer: { x: dragState.startX, y: dragState.startY },
				currentPointer: { x: pointer.clientX, y: pointer.clientY },
				viewport: { width: window.innerWidth, height: window.innerHeight },
			});

			if (hudDragMoveRafRef.current !== null) {
				cancelAnimationFrame(hudDragMoveRafRef.current);
				hudDragMoveRafRef.current = null;
			}
			hudDragPendingPointerRef.current = null;

			hudDragStartRef.current = null;
			if (hudBarTransformRef.current) {
				hudBarTransformRef.current.style.transform = `translate3d(${recordingHudOffsetRef.current.x}px, ${recordingHudOffsetRef.current.y}px, 0)`;
			}
			const wasDragging = isHudDraggingRef.current;
			isHudDraggingRef.current = false;
			setRecordingHudOffset({ ...recordingHudOffsetRef.current });
			setIsHudDragging(false);
			if (event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
			const hudBounds = mergeHudInteractiveBounds(
				[
					hudContentRef.current?.getBoundingClientRect(),
					hudBarRef.current?.getBoundingClientRect(),
					recordingWebcamPreviewContainerRef.current?.getBoundingClientRect(),
				].map((bounds) =>
					bounds
						? {
								left: bounds.left,
								top: bounds.top,
								right: bounds.right,
								bottom: bounds.bottom,
							}
						: null,
				),
			);
			if (
				wasDragging &&
				shouldRestoreHudMousePassthroughAfterDrag(hudBounds, event.clientX, event.clientY)
			) {
				window.electronAPI?.hudOverlaySetIgnoreMouse?.(true);
			}
		},
		[hudBarRef, hudContentRef, recordingWebcamPreviewContainerRef],
	);
	const resetHudPosition = useCallback(() => {
		recordingHudOffsetRef.current = { x: 0, y: 0 };
		if (hudBarTransformRef.current)
			hudBarTransformRef.current.style.transform = "translate3d(0px, 0px, 0)";
		setRecordingHudOffset({ x: 0, y: 0 });
		keepHudBarInsideViewport();
	}, [keepHudBarInsideViewport]);
	const handleHudBarKeyDown = useCallback(
		(event: KeyboardEvent<HTMLElement>) => {
			if (event.target !== event.currentTarget) return;
			const directions: Record<string, { x: number; y: number }> = {
				ArrowLeft: { x: -1, y: 0 },
				ArrowRight: { x: 1, y: 0 },
				ArrowUp: { x: 0, y: -1 },
				ArrowDown: { x: 0, y: 1 },
			};
			if (event.key === "Home") {
				event.preventDefault();
				resetHudPosition();
				return;
			}
			const direction = directions[event.key];
			if (!direction || !hudBarRef.current) return;
			event.preventDefault();
			const distance = event.shiftKey ? 40 : 10;
			const delta = { x: direction.x * distance, y: direction.y * distance };
			const rect = hudBarRef.current.getBoundingClientRect();
			const next = clampHudOffsetToViewport(
				{
					x: recordingHudOffsetRef.current.x + delta.x,
					y: recordingHudOffsetRef.current.y + delta.y,
				},
				{
					left: rect.left + delta.x,
					top: rect.top + delta.y,
					right: rect.right + delta.x,
					bottom: rect.bottom + delta.y,
				},
				{ width: window.innerWidth, height: window.innerHeight },
			);
			recordingHudOffsetRef.current = next;
			if (hudBarTransformRef.current)
				hudBarTransformRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
			setRecordingHudOffset(next);
		},
		[hudBarRef, resetHudPosition],
	);
	const handleHudBarDoubleClick = useCallback(
		(event: MouseEvent<HTMLElement>) => {
			if (!isTextOrControlTarget(event)) resetHudPosition();
		},
		[resetHudPosition],
	);

	useEffect(() => {
		return () => {
			if (hudDragMoveRafRef.current !== null) {
				cancelAnimationFrame(hudDragMoveRafRef.current);
			}
			hudDragMoveRafRef.current = null;
			hudDragPendingPointerRef.current = null;
			hudDragStartRef.current = null;
		};
	}, []);

	return {
		recordingHudOffset,
		isHudDragging,
		hudBarTransformRef,
		isHudDraggingRef,
		handleHudBarPointerDown,
		handleHudBarPointerMove,
		handleHudBarPointerUp,
		handleHudBarKeyDown,
		handleHudBarDoubleClick,
		resetHudPosition,
	};
}
