import {
	type KeyboardEvent,
	type PointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { getWebcamPositionFromPixels } from "@/components/video-editor/webcamOverlay";
import {
	acquireMemojiMirrorStream,
	MEMOJI_MIRROR_DEVICE_ID,
	type MemojiPreviewStream,
} from "@/hooks/memojiCapture";
import type { MemojiMirrorSelection } from "@/lib/memojiWindow";
import { canShowFloatingWebcamPreview } from "../floatingWebcamPreview";

const WEBCAM_PREVIEW_DRAG_THRESHOLD = 6;
const DEFAULT_WEBCAM_PREVIEW_OFFSET = { x: 0, y: 0 };

export function useWebcamPreviewOverlay({
	webcamEnabled,
	webcamDeviceId,
	memojiMirror,
	memojiPreview,
	onMemojiPreviewLost,
	onMemojiPositionChange,
	showWebcamControls,
	webcamPopoverOpen,
	hudOverlayMousePassthroughSupported,
}: {
	webcamEnabled: boolean;
	webcamDeviceId?: string;
	memojiMirror?: MemojiMirrorSelection | null;
	memojiPreview: { current: MemojiPreviewStream | null };
	onMemojiPreviewLost: () => void;
	onMemojiPositionChange: (position: { x: number; y: number }) => void;
	showWebcamControls: boolean;
	webcamPopoverOpen: boolean;
	hudOverlayMousePassthroughSupported: boolean | null;
}) {
	const [showFloatingWebcamPreview, setShowFloatingWebcamPreview] = useState(true);
	const [webcamPreviewOffset, setWebcamPreviewOffset] = useState(DEFAULT_WEBCAM_PREVIEW_OFFSET);
	const webcamPreviewOffsetRef = useRef(DEFAULT_WEBCAM_PREVIEW_OFFSET);
	const webcamPreviewRef = useRef<HTMLVideoElement | null>(null);
	const recordingWebcamPreviewRef = useRef<HTMLVideoElement | null>(null);
	const recordingWebcamPreviewContainerRef = useRef<HTMLDivElement | null>(null);
	const previewStreamRef = useRef<MediaStream | null>(null);
	const previewDragMoveRafRef = useRef<number | null>(null);
	const previewDragPendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
	const webcamPreviewDragStartRef = useRef<{
		pointerId: number;
		startX: number;
		startY: number;
		originX: number;
		originY: number;
		initialLeft: number;
		initialTop: number;
		previewWidth: number;
		previewHeight: number;
		dragging: boolean;
	} | null>(null);
	const isWebcamPreviewDraggingRef = useRef(false);
	const useMemoji = webcamDeviceId === MEMOJI_MIRROR_DEVICE_ID;
	const syncMemojiPosition = useCallback(
		(element: HTMLDivElement) => {
			if (!useMemoji) return;
			const rect = element.getBoundingClientRect();
			onMemojiPositionChange(
				getWebcamPositionFromPixels(
					rect.left,
					rect.top,
					window.innerWidth - rect.width,
					window.innerHeight - rect.height,
				),
			);
		},
		[useMemoji, onMemojiPositionChange],
	);
	const previewSourceAvailable = webcamEnabled && (!useMemoji || Boolean(memojiMirror));
	const showRecordingWebcamPreview =
		previewSourceAvailable &&
		canShowFloatingWebcamPreview(
			showFloatingWebcamPreview,
			hudOverlayMousePassthroughSupported,
		);
	const shouldStreamWebcamPreview =
		previewSourceAvailable &&
		(showRecordingWebcamPreview || (showWebcamControls && webcamPopoverOpen));

	useEffect(() => {
		if (!webcamEnabled) {
			webcamPreviewOffsetRef.current = DEFAULT_WEBCAM_PREVIEW_OFFSET;
			setWebcamPreviewOffset(DEFAULT_WEBCAM_PREVIEW_OFFSET);
			if (recordingWebcamPreviewContainerRef.current) {
				recordingWebcamPreviewContainerRef.current.style.transform = "translate(0px, 0px)";
			}
			webcamPreviewDragStartRef.current = null;
			isWebcamPreviewDraggingRef.current = false;
			setShowFloatingWebcamPreview(true);
		}
	}, [webcamEnabled]);

	const handleWebcamPreviewPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) {
			return;
		}

		const previewRect = event.currentTarget.getBoundingClientRect();

		event.preventDefault();
		window.electronAPI?.hudOverlaySetIgnoreMouse?.(false);
		webcamPreviewDragStartRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			originX: webcamPreviewOffsetRef.current.x,
			originY: webcamPreviewOffsetRef.current.y,
			initialLeft: previewRect.left,
			initialTop: previewRect.top,
			previewWidth: previewRect.width,
			previewHeight: previewRect.height,
			dragging: false,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	}, []);

	const applyPreviewPosition = useCallback((clientX: number, clientY: number) => {
		const dragState = webcamPreviewDragStartRef.current;
		if (!dragState) return;
		const clampedLeft = Math.min(
			Math.max(0, dragState.initialLeft + clientX - dragState.startX),
			Math.max(0, window.innerWidth - dragState.previewWidth),
		);
		const clampedTop = Math.min(
			Math.max(0, dragState.initialTop + clientY - dragState.startY),
			Math.max(0, window.innerHeight - dragState.previewHeight),
		);
		const nextOffset = {
			x: dragState.originX + clampedLeft - dragState.initialLeft,
			y: dragState.originY + clampedTop - dragState.initialTop,
		};
		webcamPreviewOffsetRef.current = nextOffset;
		if (recordingWebcamPreviewContainerRef.current) {
			recordingWebcamPreviewContainerRef.current.style.transform = `translate(${nextOffset.x}px, ${nextOffset.y}px)`;
		}
	}, []);

	const handleWebcamPreviewPointerMove = useCallback(
		(event: PointerEvent<HTMLDivElement>) => {
			const dragState = webcamPreviewDragStartRef.current;
			if (!dragState || dragState.pointerId !== event.pointerId) {
				return;
			}

			const deltaX = event.clientX - dragState.startX;
			const deltaY = event.clientY - dragState.startY;

			if (!dragState.dragging && Math.hypot(deltaX, deltaY) < WEBCAM_PREVIEW_DRAG_THRESHOLD) {
				return;
			}

			if (!dragState.dragging) {
				dragState.dragging = true;
				isWebcamPreviewDraggingRef.current = true;
			}

			previewDragPendingPointerRef.current = {
				clientX: event.clientX,
				clientY: event.clientY,
			};
			if (previewDragMoveRafRef.current !== null) {
				return;
			}

			previewDragMoveRafRef.current = requestAnimationFrame(() => {
				previewDragMoveRafRef.current = null;
				const pointer = previewDragPendingPointerRef.current;
				if (pointer) applyPreviewPosition(pointer.clientX, pointer.clientY);
			});
		},
		[applyPreviewPosition],
	);

	const handleWebcamPreviewPointerUp = useCallback(
		(event: PointerEvent<HTMLDivElement>) => {
			const dragState = webcamPreviewDragStartRef.current;
			if (!dragState || dragState.pointerId !== event.pointerId) {
				return;
			}
			if (previewDragMoveRafRef.current !== null) {
				cancelAnimationFrame(previewDragMoveRafRef.current);
				previewDragMoveRafRef.current = null;
			}
			previewDragPendingPointerRef.current = null;

			const wasDragging = dragState.dragging;
			if (wasDragging && event.type === "pointerup") {
				applyPreviewPosition(event.clientX, event.clientY);
			}
			webcamPreviewDragStartRef.current = null;
			isWebcamPreviewDraggingRef.current = false;
			setWebcamPreviewOffset({ ...webcamPreviewOffsetRef.current });
			if (event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
			if (wasDragging) {
				syncMemojiPosition(event.currentTarget);
				window.electronAPI?.hudOverlaySetIgnoreMouse?.(true);
			}
		},
		[applyPreviewPosition, syncMemojiPosition],
	);

	const handleWebcamPreviewKeyDown = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			const step = event.shiftKey ? 32 : 8;
			const delta = {
				ArrowLeft: { x: -step, y: 0 },
				ArrowRight: { x: step, y: 0 },
				ArrowUp: { x: 0, y: -step },
				ArrowDown: { x: 0, y: step },
			}[event.key];
			if (!delta || !useMemoji) return;
			event.preventDefault();
			const element = event.currentTarget;
			const rect = element.getBoundingClientRect();
			const left = Math.min(
				Math.max(0, rect.left + delta.x),
				Math.max(0, window.innerWidth - rect.width),
			);
			const top = Math.min(
				Math.max(0, rect.top + delta.y),
				Math.max(0, window.innerHeight - rect.height),
			);
			const next = {
				x: webcamPreviewOffsetRef.current.x + left - rect.left,
				y: webcamPreviewOffsetRef.current.y + top - rect.top,
			};
			webcamPreviewOffsetRef.current = next;
			element.style.transform = `translate(${next.x}px, ${next.y}px)`;
			setWebcamPreviewOffset(next);
			syncMemojiPosition(element);
		},
		[useMemoji, syncMemojiPosition],
	);

	const attachPreviewStreamToNode = useCallback((videoElement: HTMLVideoElement | null) => {
		const previewStream = previewStreamRef.current;
		if (!videoElement || !previewStream || videoElement.srcObject === previewStream) {
			return;
		}

		videoElement.srcObject = previewStream;
		const playPromise = videoElement.play();
		if (playPromise) {
			playPromise.catch(() => {
				// Ignore autoplay interruptions while the preview element mounts.
			});
		}
	}, []);

	const setWebcamPreviewNode = useCallback(
		(node: HTMLVideoElement | null) => {
			webcamPreviewRef.current = node;
			attachPreviewStreamToNode(node);
		},
		[attachPreviewStreamToNode],
	);

	const setRecordingWebcamPreviewNode = useCallback(
		(node: HTMLVideoElement | null) => {
			recordingWebcamPreviewRef.current = node;
			attachPreviewStreamToNode(node);
		},
		[attachPreviewStreamToNode],
	);

	useEffect(() => {
		return () => {
			if (previewDragMoveRafRef.current !== null) {
				cancelAnimationFrame(previewDragMoveRafRef.current);
			}
			previewDragMoveRafRef.current = null;
			previewDragPendingPointerRef.current = null;
		};
	}, []);

	useEffect(() => {
		let mounted = true;

		const startPreview = async () => {
			if (!shouldStreamWebcamPreview) {
				return;
			}

			try {
				const previewStream = useMemoji
					? await acquireMemojiMirrorStream(memojiMirror)
					: await navigator.mediaDevices.getUserMedia({
							video: webcamDeviceId
								? {
										deviceId: { exact: webcamDeviceId },
										width: { ideal: 320 },
										height: { ideal: 320 },
										frameRate: { ideal: 24, max: 30 },
									}
								: {
										width: { ideal: 320 },
										height: { ideal: 320 },
										frameRate: { ideal: 24, max: 30 },
									},
							audio: false,
						});

				if (!mounted) {
					previewStream.getTracks().forEach((track) => track.stop());
					return;
				}

				previewStreamRef.current = previewStream;
				if (useMemoji && memojiMirror)
					memojiPreview.current = { selection: memojiMirror, stream: previewStream };
				if (useMemoji) {
					previewStream.getVideoTracks()[0]?.addEventListener(
						"ended",
						() => {
							if (mounted) onMemojiPreviewLost();
						},
						{ once: true },
					);
				}
				attachPreviewStreamToNode(webcamPreviewRef.current);
				attachPreviewStreamToNode(recordingWebcamPreviewRef.current);
				if (useMemoji && memojiMirror?.requirePortrait) {
					console.info("Recordly connected the iPhone preview automatically.");
				}
			} catch (error) {
				console.warn("Failed to start live webcam preview:", error);
				if (useMemoji && mounted) onMemojiPreviewLost();
			}
		};

		void startPreview();

		return () => {
			mounted = false;
			const previewNode = webcamPreviewRef.current;
			const recordingPreviewNode = recordingWebcamPreviewRef.current;
			const previewStream = previewStreamRef.current;
			if (memojiPreview.current?.stream === previewStream) memojiPreview.current = null;

			[previewNode, recordingPreviewNode]
				.filter((node): node is HTMLVideoElement => Boolean(node))
				.forEach((videoElement) => {
					videoElement.pause();
					videoElement.srcObject = null;
				});
			previewStream?.getTracks().forEach((track) => track.stop());
			if (previewStreamRef.current === previewStream) {
				previewStreamRef.current = null;
			}
		};
	}, [
		attachPreviewStreamToNode,
		memojiMirror,
		memojiPreview,
		onMemojiPreviewLost,
		shouldStreamWebcamPreview,
		useMemoji,
		webcamDeviceId,
	]);

	return {
		showFloatingWebcamPreview,
		setShowFloatingWebcamPreview,
		webcamPreviewOffset,
		recordingWebcamPreviewContainerRef,
		isWebcamPreviewDraggingRef,
		webcamPreviewDragStartRef,
		handleWebcamPreviewPointerDown,
		handleWebcamPreviewPointerMove,
		handleWebcamPreviewPointerUp,
		handleWebcamPreviewKeyDown,
		setWebcamPreviewNode,
		setRecordingWebcamPreviewNode,
		showRecordingWebcamPreview,
	};
}
