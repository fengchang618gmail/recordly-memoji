import {
	ArrowClockwiseIcon,
	CaretUpIcon,
	DotsThreeVerticalIcon,
	MicrophoneIcon,
	MicrophoneSlashIcon,
	MinusIcon,
	MonitorIcon,
	SmileyIcon,
	TimerIcon,
	VideoCameraIcon,
	VideoCameraSlashIcon,
	XIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { RxDragHandleDots2 } from "react-icons/rx";
import { toast } from "sonner";
import { Separator } from "@/components/ui/separator";
import { useScopedT } from "../../contexts/I18nContext";
import {
	AUTO_START_MEMOJI,
	acquireMemojiMirrorStream,
	MEMOJI_MIRROR_DEVICE_ID,
	MemojiCaptureError,
	type MemojiPreviewStream,
} from "../../hooks/memojiCapture";
import { useMicrophoneDevices } from "../../hooks/useMicrophoneDevices";
import { useScreenRecorder } from "../../hooks/useScreenRecorder";
import { useVideoDevices } from "../../hooks/useVideoDevices";
import { supportsHudCaptureProtection } from "../../lib/hudCaptureProtection";
import {
	DEFAULT_MEMOJI_POSITION,
	getMemojiCropRegion,
	MEMOJI_OVERLAY_SIZE,
} from "../../lib/memojiOverlay";
import { findAutomaticMemojiMirror, type MemojiMirrorSelection } from "../../lib/memojiWindow";
import { Button } from "../ui/button";
import { getWebcamCropStyle } from "../video-editor/webcamOverlay";
import { HudInteractionContext } from "./contexts/HudInteractionContext";
import { canToggleFloatingWebcamPreview } from "./floatingWebcamPreview";
import { useHudBarDrag } from "./hooks/useHudBarDrag";
import { useMemojiGuideVisibility } from "./hooks/useMemojiGuideVisibility";
import { useLaunchHudInteractionState } from "./hooks/useLaunchHudInteractionState";
import { useLaunchWindowActions } from "./hooks/useLaunchWindowActions";
import { useLaunchWindowSystemState } from "./hooks/useLaunchWindowSystemState";
import { useMemojiPermissions } from "./hooks/useMemojiPermissions";
import { useRecordingTimer } from "./hooks/useRecordingTimer";
import { useWebcamPreviewOverlay } from "./hooks/useWebcamPreviewOverlay";
import styles from "./LaunchWindow.module.css";
import { MarqueeText } from "./MarqueeText";
import { MemojiGuide } from "./MemojiGuide";
import { CountdownPopover } from "./popovers/CountdownPopover";
import {
	LaunchPopoverCoordinatorProvider,
	useLaunchPopoverCoordinator,
} from "./popovers/LaunchPopoverCoordinator";
import { MemojiPopover } from "./popovers/MemojiPopover";
import { MicPopover } from "./popovers/MicPopover";
import { MorePopover } from "./popovers/MorePopover";
import { ProjectPopover } from "./popovers/ProjectPopover";
import { SourcePopover } from "./popovers/SourcePopover";
import { WebcamPopover } from "./popovers/WebcamPopover";
import { RecordingControls } from "./RecordingControls";

const SHOW_DEV_UPDATE_PREVIEW = import.meta.env.DEV;
const MEMOJI_DISCOVERY_INTERVAL_MS = 3500;
const MEMOJI_WIRED_RETRY_INTERVAL_MS = 10000;

export function LaunchWindow() {
	return (
		<LaunchPopoverCoordinatorProvider>
			<LaunchWindowContent />
		</LaunchPopoverCoordinatorProvider>
	);
}

function LaunchWindowContent() {
	const t = useScopedT("launch");
	const { openId, requestClose, requestOpen } = useLaunchPopoverCoordinator();
	const [memojiMirror, setMemojiMirror] = useState<MemojiMirrorSelection | null>(null);
	const {
		open: memojiGuideOpen,
		collapse: collapseMemojiGuide,
		expand: openMemojiGuide,
	} = useMemojiGuideVisibility();
	const [memojiSourceBlack, setMemojiSourceBlack] = useState(false);
	const [memojiSetupIssue, setMemojiSetupIssue] = useState<string | null>(null);
	const nextWiredAttempt = useRef(0);
	const memojiPreview = useRef<MemojiPreviewStream | null>(null);
	const [memojiRecovering, setMemojiRecovering] = useState(false);
	const memojiPosition = useRef(DEFAULT_MEMOJI_POSITION);
	const [memojiPreviewSize, setMemojiPreviewSize] = useState({ width: 590, height: 1280 });
	const onMemojiPositionChange = useCallback((position: { x: number; y: number }) => {
		memojiPosition.current = position;
	}, []);

	const {
		recording,
		paused,
		starting,
		finalizing,
		countdownActive,
		toggleRecording,
		pauseRecording,
		resumeRecording,
		cancelRecording,
		microphoneEnabled,
		setMicrophoneEnabled,
		microphoneDeviceId,
		setMicrophoneDeviceId,
		systemAudioEnabled,
		setSystemAudioEnabled,
		webcamEnabled,
		setWebcamEnabled,
		webcamDeviceId,
		setWebcamDeviceId,
		countdownDelay,
		setCountdownDelay,
		preparePermissions,
	} = useScreenRecorder(memojiMirror, memojiPosition, memojiPreview);
	const memojiEnabled = webcamEnabled && webcamDeviceId === MEMOJI_MIRROR_DEVICE_ID;

	const { elapsed, formatTime } = useRecordingTimer(recording, paused);
	const hudContentRef = useRef<HTMLDivElement>(null);
	const hudBarRef = useRef<HTMLDivElement>(null);

	const {
		selectedSource,
		hasSelectedSource,
		projectLibraryEntries,
		handleSourceSelect,
		openVideoFile,
		openProjectFromLibrary,
		syncSelectedSource,
		refreshProjectLibrary,
	} = useLaunchWindowActions();

	const showWebcamControls = webcamEnabled && !recording;
	const { devices, selectedDeviceId, setSelectedDeviceId } = useMicrophoneDevices(
		microphoneEnabled || openId === "mic",
		microphoneDeviceId,
	);
	const {
		devices: videoDevices,
		selectedDeviceId: selectedVideoDeviceId,
		setSelectedDeviceId: setSelectedVideoDeviceId,
	} = useVideoDevices((webcamEnabled && !memojiEnabled) || openId === "webcam");

	const {
		hudOverlayMousePassthroughSupported,
		platform,
		appVersion,
		hideHudFromCapture,
		chooseRecordingsDirectory,
		toggleHudCaptureProtection,
	} = useLaunchWindowSystemState(preparePermissions, AUTO_START_MEMOJI);
	const { permission: memojiPermission, refresh: refreshMemojiPermission } = useMemojiPermissions(
		AUTO_START_MEMOJI && platform === "darwin",
	);

	const hudCaptureProtectionSupported = supportsHudCaptureProtection(platform ?? "");
	const waitingForMemoji = memojiEnabled && (!memojiMirror || memojiRecovering);
	const memojiGuideReady = Boolean(memojiMirror && !memojiRecovering && !memojiSourceBlack);
	const memojiWaitLabel = t(
		memojiRecovering
			? "recording.memojiChecking"
			: memojiSourceBlack
				? "recording.memojiMirrorBlack"
				: (memojiSetupIssue ?? "recording.memojiWaiting"),
	);
	const shouldConnectMemoji =
		AUTO_START_MEMOJI &&
		platform === "darwin" &&
		memojiEnabled &&
		!memojiMirror &&
		!recording &&
		!starting &&
		!finalizing &&
		openId !== "memoji";

	useEffect(() => {
		if (!shouldConnectMemoji) return;
		let active = true;
		let timer: number | undefined;
		const checkForMirror = async () => {
			try {
				const permission = await window.electronAPI.getScreenRecordingPermissionStatus();
				if (active && permission.status === "granted") {
					const sources = await window.electronAPI.getMemojiMirrors();
					const selection = findAutomaticMemojiMirror(sources);
					if (active && selection) {
						try {
							const stream = await acquireMemojiMirrorStream(selection);
							stream.getTracks().forEach((track) => track.stop());
							if (active) {
								setMemojiSourceBlack(false);
								setMemojiSetupIssue(null);
								setMemojiMirror(selection);
							}
							return;
						} catch (error) {
							if (active) {
								setMemojiSourceBlack(
									error instanceof MemojiCaptureError &&
										error.reason === "memojiMirrorBlack",
								);
							}
						}
					} else if (active) {
						setMemojiSourceBlack(false);
					}
					if (active && Date.now() >= nextWiredAttempt.current) {
						const result = await window.electronAPI.prepareWiredMemojiPreview();
						nextWiredAttempt.current = Date.now() + MEMOJI_WIRED_RETRY_INTERVAL_MS;
						if (active) {
							setMemojiSetupIssue(
								result === "device-unavailable" || result === "multiple-devices"
									? "recording.memojiAutoSetupFailed"
									: null,
							);
						}
					}
				}
			} catch (error) {
				console.warn("Could not discover the iPhone screen preview:", error);
			}
			if (active) timer = window.setTimeout(checkForMirror, MEMOJI_DISCOVERY_INTERVAL_MS);
		};
		void checkForMirror();

		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [shouldConnectMemoji]);

	const onMemojiPreviewLost = useCallback(() => {
		nextWiredAttempt.current = 0;
		setMemojiMirror(null);
	}, []);

	useEffect(() => {
		setMemojiRecovering(false);
		if (!memojiEnabled || memojiMirror?.transport !== "usb") return;
		let active = true;
		const checkSignal = async () => {
			try {
				const status = await window.electronAPI.getWiredMemojiSignal(
					memojiMirror.processId,
				);
				if (!active) return;
				if (status === "disconnected") onMemojiPreviewLost();
				else setMemojiRecovering(status === "recovering");
			} catch (error) {
				console.warn("Could not read the wired preview status:", error);
			}
		};
		void checkSignal();
		const interval = window.setInterval(checkSignal, 1000);
		return () => {
			active = false;
			window.clearInterval(interval);
		};
	}, [memojiEnabled, memojiMirror, onMemojiPreviewLost]);

	useEffect(() => {
		if (!selectedDeviceId) {
			return;
		}

		setMicrophoneDeviceId(selectedDeviceId === "default" ? undefined : selectedDeviceId);
	}, [selectedDeviceId, setMicrophoneDeviceId]);

	useEffect(() => {
		if (
			webcamDeviceId !== MEMOJI_MIRROR_DEVICE_ID &&
			selectedVideoDeviceId &&
			selectedVideoDeviceId !== "default"
		) {
			setWebcamDeviceId(selectedVideoDeviceId);
		}
	}, [selectedVideoDeviceId, setWebcamDeviceId, webcamDeviceId]);

	const {
		showFloatingWebcamPreview,
		setShowFloatingWebcamPreview,
		showRecordingWebcamPreview,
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
	} = useWebcamPreviewOverlay({
		webcamEnabled,
		memojiMirror,
		memojiPreview,
		onMemojiPreviewLost,
		onMemojiPositionChange,
		webcamDeviceId,
		showWebcamControls,
		webcamPopoverOpen: openId === "webcam",
		hudOverlayMousePassthroughSupported,
	});
	useEffect(() => {
		if (!webcamEnabled) memojiPosition.current = DEFAULT_MEMOJI_POSITION;
	}, [webcamEnabled]);

	useEffect(() => {
		window.electronAPI?.hudOverlaySetWebcamPreviewVisible?.(showRecordingWebcamPreview);
	}, [showRecordingWebcamPreview]);

	useEffect(() => {
		return () => {
			window.electronAPI?.hudOverlaySetWebcamPreviewVisible?.(false);
		};
	}, []);

	const {
		recordingHudOffset,
		isHudDragging,
		hudBarTransformRef,
		isHudDraggingRef,
		handleHudBarPointerDown,
		handleHudBarPointerMove,
		handleHudBarPointerUp,
		handleHudBarKeyDown,
		resetHudPosition,
	} = useHudBarDrag({
		hudContentRef,
		hudBarRef,
		recordingWebcamPreviewContainerRef,
		storageKey: AUTO_START_MEMOJI ? "memoji.toolbar-position.v1" : undefined,
	});
	const guideRef = useRef<HTMLDivElement>(null);
	const guideDrag = useHudBarDrag({
		hudContentRef: guideRef,
		hudBarRef: guideRef,
		recordingWebcamPreviewContainerRef,
		storageKey: "memoji.guide-position.v1",
		active: memojiGuideOpen,
	});

	const { handleHudMouseEnter, handleHudMouseLeave, beginInteractiveHudAction } =
		useLaunchHudInteractionState({
			openId,
			isHudDraggingRef,
			isGuideDraggingRef: guideDrag.isHudDraggingRef,
			isWebcamPreviewDraggingRef,
			webcamPreviewDragStartRef,
		});

	useEffect(() => {
		let mounted = true;

		void window.electronAPI.getSelectedSource().then((source) => {
			if (mounted) syncSelectedSource(source);
		});

		const cleanup = window.electronAPI.onSelectedSourceChanged((source) => {
			if (mounted) syncSelectedSource(source);
		});

		return () => {
			mounted = false;
			cleanup?.();
		};
	}, [syncSelectedSource]);

	const hudStateTransition = {
		duration: 0.24,
		ease: [0.22, 1, 0.36, 1] as const,
	};

	const recordingControls = (
		<RecordingControls
			paused={paused}
			microphoneEnabled={microphoneEnabled}
			elapsed={elapsed}
			onToggleMicrophone={() => setMicrophoneEnabled(!microphoneEnabled)}
			onPauseResume={paused ? resumeRecording : pauseRecording}
			onStopRecording={toggleRecording}
			onHideHud={() => window.electronAPI?.hudOverlayHide?.()}
			onCancelRecording={cancelRecording}
			formatTime={formatTime}
		/>
	);

	const idleControls = (
		<>
			{platform !== "linux" && (
				<>
					<SourcePopover
						selectedSource={selectedSource}
						onSourceSelect={handleSourceSelect}
						onOpen={beginInteractiveHudAction}
						trigger={
							<Button
								variant="outline"
								size="lg"
								className={`${styles.electronNoDrag} group gap-2 px-3 min-w-0 max-w-[180px] rounded-[11px] font-medium text-[12px] shrink-0 border-[var(--launch-border)] bg-[var(--launch-surface)] text-[var(--launch-text)] hover:border-[var(--launch-border-strong)] hover:bg-[var(--launch-hover)] transition-all ${openId === "sources" ? "border-[var(--launch-border-strong)] bg-[var(--launch-hover)]" : ""}`}
								title={selectedSource}
							>
								<MonitorIcon size={16} className="shrink-0" />
								<div className="flex-1 min-w-0 overflow-hidden">
									<MarqueeText text={selectedSource} />
								</div>
								<CaretUpIcon
									size={10}
									className={`text-[#6b6b78] ml-0.5 shrink-0 transition-transform duration-200 ${
										openId === "sources" ? "" : "rotate-180"
									}`}
								/>
							</Button>
						}
					/>

					<Separator orientation="vertical" className="mx-[5px] h-6" />
				</>
			)}

			<MicPopover
				disabled={recording}
				systemAudioEnabled={systemAudioEnabled}
				onToggleSystemAudio={() => setSystemAudioEnabled(!systemAudioEnabled)}
				microphoneEnabled={microphoneEnabled}
				onDisableMicrophone={() => setMicrophoneEnabled(false)}
				devices={devices}
				microphoneDeviceId={microphoneDeviceId}
				selectedDeviceId={selectedDeviceId}
				onSelectDevice={(deviceId) => {
					setMicrophoneEnabled(true);
					setSelectedDeviceId(deviceId);
					setMicrophoneDeviceId(deviceId === "default" ? undefined : deviceId);
				}}
				trigger={
					<Button
						variant="ghost"
						size="icon"
						iconSize="lg"
						title={
							microphoneEnabled
								? t("recording.disableMicrophone")
								: t("recording.enableMicrophone")
						}
						className={microphoneEnabled ? styles.ibActive : ""}
					>
						{microphoneEnabled ? (
							<MicrophoneIcon size={18} />
						) : (
							<MicrophoneSlashIcon size={18} />
						)}
					</Button>
				}
			/>

			<WebcamPopover
				disabled={recording}
				webcamEnabled={webcamEnabled}
				onDisableWebcam={() => setWebcamEnabled(false)}
				canToggleFloatingPreview={canToggleFloatingWebcamPreview(
					hudOverlayMousePassthroughSupported,
				)}
				showFloatingWebcamPreview={showFloatingWebcamPreview}
				onToggleFloatingPreview={() => setShowFloatingWebcamPreview((current) => !current)}
				showWebcamControls={showWebcamControls}
				memojiEnabled={memojiEnabled}
				setWebcamPreviewNode={setWebcamPreviewNode}
				videoDevices={videoDevices}
				webcamDeviceId={webcamDeviceId}
				selectedVideoDeviceId={selectedVideoDeviceId}
				onSelectVideoDevice={(deviceId) => {
					setWebcamEnabled(true);
					setSelectedVideoDeviceId(deviceId);
					setWebcamDeviceId(deviceId);
				}}
				trigger={
					<Button
						variant="ghost"
						size="icon"
						iconSize="lg"
						title={
							webcamEnabled
								? t("recording.disableWebcam")
								: t("recording.enableWebcam")
						}
						className={webcamEnabled ? styles.ibActive : ""}
					>
						{webcamEnabled ? (
							<VideoCameraIcon size={18} />
						) : (
							<VideoCameraSlashIcon size={18} />
						)}
					</Button>
				}
			/>
			{platform === "darwin" && (
				<MemojiPopover
					selection={memojiEnabled ? memojiMirror : null}
					onConnect={(selection) => {
						setMemojiMirror(selection);
						setWebcamDeviceId(MEMOJI_MIRROR_DEVICE_ID);
						setWebcamEnabled(true);
						setSystemAudioEnabled(false);
						setShowFloatingWebcamPreview(true);
						toast.success(t("recording.memojiReady"));
					}}
					trigger={
						<Button
							variant="ghost"
							size="icon"
							iconSize="lg"
							disabled={recording || starting || finalizing || countdownActive}
							title={t("recording.memojiMode")}
							aria-label={t("recording.memojiMode")}
							className={memojiEnabled && memojiMirror ? styles.ibActive : ""}
						>
							<SmileyIcon size={18} />
						</Button>
					}
				/>
			)}
			{AUTO_START_MEMOJI && waitingForMemoji && (
				<span
					role="status"
					className="max-w-32 truncate text-xs text-[var(--launch-text-muted)]"
					title={memojiWaitLabel}
				>
					{memojiWaitLabel}
				</span>
			)}

			<CountdownPopover
				countdownDelay={countdownDelay}
				onSelectDelay={setCountdownDelay}
				trigger={
					<Button
						variant="ghost"
						size="icon"
						iconSize="lg"
						title={t("recording.countdownDelay")}
						className={countdownDelay > 0 ? styles.ibActive : ""}
					>
						<TimerIcon size={18} />
					</Button>
				}
			/>

			<button
				type="button"
				className={`${styles.recBtn} ${styles.electronNoDrag}`}
				onClick={
					hasSelectedSource || platform === "linux"
						? () => {
								requestClose("memoji");
								if (waitingForMemoji) {
									toast.info(memojiWaitLabel, {
										description: t("recording.memojiSetupDescription"),
									});
									return;
								}
								toggleRecording();
							}
						: () => {
								beginInteractiveHudAction();
								requestOpen("sources");
							}
				}
				disabled={starting || countdownActive}
				title={t("recording.record")}
			>
				<div className={styles.recDot} />
			</button>

			<Separator orientation="vertical" className="mx-[5px] h-6" />

			<div className="relative w-0 h-0">
				<ProjectPopover
					entries={projectLibraryEntries}
					onOpenProject={openProjectFromLibrary}
					trigger={<div className="absolute inset-0 pointer-events-none opacity-0" />}
				/>
			</div>

			<MorePopover
				supportsHudCaptureProtection={hudCaptureProtectionSupported}
				hideHudFromCapture={hideHudFromCapture}
				onToggleHudCaptureProtection={() => {
					void toggleHudCaptureProtection();
				}}
				onChooseRecordingsDirectory={() => {
					void chooseRecordingsDirectory();
				}}
				onOpenVideoFile={() => {
					void openVideoFile();
				}}
				onOpenProjectBrowser={() => {
					refreshProjectLibrary().then(() => {
						requestOpen("projects");
					});
				}}
				showDevUpdatePreview={SHOW_DEV_UPDATE_PREVIEW}
				onPreviewUpdateUi={() => {
					if (openId) requestClose(openId);
					void window.electronAPI.previewUpdateToast().catch((error) => {
						console.warn("Failed to preview update toast:", error);
					});
				}}
				appVersion={appVersion}
				trigger={
					<Button variant="ghost" size="icon" iconSize="lg" title={t("recording.more")}>
						<DotsThreeVerticalIcon size={18} />
					</Button>
				}
			/>

			<Button
				variant="ghost"
				size="icon"
				iconSize="lg"
				onClick={() => window.electronAPI?.hudOverlayHide?.()}
				title={t("recording.hideHud")}
			>
				<MinusIcon size={16} />
			</Button>

			<Button
				variant="ghost"
				size="icon"
				iconSize="lg"
				onClick={() => window.electronAPI?.hudOverlayClose?.()}
				title={t("recording.closeApp")}
			>
				<XIcon size={16} />
			</Button>
		</>
	);

	const finalizingControls = (
		<div className={styles.finalizingState}>
			<ArrowClockwiseIcon size={15} className={styles.finalizingSpin} />
			<div className={styles.finalizingCopy}>
				<span>{t("recording.preparing", "Preparing recording")}</span>
				<small>{t("recording.preparingSubtitle", "Opening the editor in a moment")}</small>
			</div>
		</div>
	);

	const hudMode = finalizing ? "finalizing" : recording ? "recording" : "idle";
	const useNativeHudBarDrag =
		platform === "linux" || hudOverlayMousePassthroughSupported === false;
	const shouldAnimateHudLayout = !recording && !showRecordingWebcamPreview && !isHudDragging;

	return (
		<HudInteractionContext.Provider
			value={{ onMouseEnter: handleHudMouseEnter, onMouseLeave: handleHudMouseLeave }}
		>
			<div
				className="w-full flex justify-center bg-transparent overflow-visible items-end pb-5 pointer-events-none"
				style={{ height: "100vh" }}
			>
				<div
					ref={hudContentRef}
					className="flex items-center overflow-visible flex-col-reverse pointer-events-none"
				>
					<div className="flex flex-col items-center pointer-events-none p-2">
						<div
							ref={hudBarTransformRef}
							style={{
								transform: `translate3d(${recordingHudOffset.x}px, ${recordingHudOffset.y}px, 0)`,
							}}
						>
							<motion.div
								ref={hudBarRef}
								layout={shouldAnimateHudLayout}
								transition={hudStateTransition}
								className={`${styles.bar} launch-theme mb-2 pointer-events-auto`}
								onMouseEnter={handleHudMouseEnter}
								onMouseLeave={handleHudMouseLeave}
							>
								<button
									type="button"
									// Linux compositors and non-passthrough Windows fallback windows
									// need native window dragging; the JS drag path only translates
									// content inside the HUD window.
									className={`${styles.dragHandle} ${
										useNativeHudBarDrag ? styles.electronDrag : ""
									}`}
									onPointerDown={handleHudBarPointerDown}
									onPointerMove={handleHudBarPointerMove}
									onPointerUp={handleHudBarPointerUp}
									onPointerCancel={handleHudBarPointerUp}
									onLostPointerCapture={handleHudBarPointerUp}
									onKeyDown={handleHudBarKeyDown}
									onDoubleClick={resetHudPosition}
									title="按住拖动工具栏；双击复位，也可用方向键移动"
									aria-label="拖动工具栏，双击复位，可用方向键移动"
								>
									<RxDragHandleDots2 size={20} aria-hidden="true" />
									<span>拖动工具栏</span>
								</button>

								<div className={styles.barStateViewport}>
									<AnimatePresence initial={false} mode="wait">
										<motion.div
											key={hudMode}
											layout={shouldAnimateHudLayout}
											className={styles.barState}
											initial={{
												opacity: 0,
												y: 10,
												scale: 0.985,
												filter: "blur(8px)",
											}}
											animate={{
												opacity: 1,
												y: 0,
												scale: 1,
												filter: "blur(0px)",
											}}
											exit={{
												opacity: 0,
												y: -10,
												scale: 0.985,
												filter: "blur(6px)",
											}}
											transition={hudStateTransition}
										>
											{finalizing
												? finalizingControls
												: recording
													? recordingControls
													: idleControls}
										</motion.div>
									</AnimatePresence>
								</div>
							</motion.div>
						</div>
						{showRecordingWebcamPreview && (
							<div
								ref={recordingWebcamPreviewContainerRef}
								className={`${styles.recordingWebcamPreview} ${memojiEnabled ? styles.memojiPreview : ""} ${styles.electronNoDrag} pointer-events-auto`}
								data-hud-interactive
								tabIndex={memojiEnabled ? 0 : undefined}
								title={t(
									memojiEnabled ? "recording.memojiMode" : "recording.webcam",
								)}
								style={{
									transform: `translate(${webcamPreviewOffset.x}px, ${webcamPreviewOffset.y}px)`,
									...(memojiEnabled
										? {
												width: `${MEMOJI_OVERLAY_SIZE}vmin`,
												height: `${MEMOJI_OVERLAY_SIZE}vmin`,
											}
										: {}),
								}}
								onMouseEnter={handleHudMouseEnter}
								onMouseLeave={handleHudMouseLeave}
								onPointerDown={handleWebcamPreviewPointerDown}
								onPointerMove={handleWebcamPreviewPointerMove}
								onPointerUp={handleWebcamPreviewPointerUp}
								onPointerCancel={handleWebcamPreviewPointerUp}
								onLostPointerCapture={handleWebcamPreviewPointerUp}
								onKeyDown={handleWebcamPreviewKeyDown}
							>
								<video
									ref={setRecordingWebcamPreviewNode}
									className={styles.recordingWebcamPreviewVideo}
									muted
									playsInline
									onLoadedMetadata={({ currentTarget: video }) => {
										if (
											memojiEnabled &&
											video.videoWidth &&
											video.videoHeight
										) {
											setMemojiPreviewSize({
												width: video.videoWidth,
												height: video.videoHeight,
											});
										}
									}}
									style={
										memojiEnabled
											? {
													position: "absolute",
													objectFit: "fill",
													visibility: memojiRecovering
														? "hidden"
														: "visible",
													borderRadius: 0,
													...getWebcamCropStyle(
														getMemojiCropRegion(
															memojiPreviewSize.width,
															memojiPreviewSize.height,
														),
														memojiPreviewSize.width,
														memojiPreviewSize.height,
													),
												}
											: { transform: "scaleX(-1)" }
									}
								/>
							</div>
						)}
						{AUTO_START_MEMOJI &&
							platform === "darwin" &&
							!recording &&
							!finalizing &&
							(memojiGuideOpen ? (
								<div
									ref={guideDrag.hudBarTransformRef}
									style={{
										transform: `translate3d(${guideDrag.recordingHudOffset.x}px, ${guideDrag.recordingHudOffset.y}px, 0)`,
									}}
									onMouseEnter={handleHudMouseEnter}
									onMouseLeave={handleHudMouseLeave}
								>
									<div ref={guideRef}>
										<MemojiGuide
											dragHandleProps={{
												onPointerDown: guideDrag.handleHudBarPointerDown,
												onPointerMove: guideDrag.handleHudBarPointerMove,
												onPointerUp: guideDrag.handleHudBarPointerUp,
												onPointerCancel: guideDrag.handleHudBarPointerUp,
												onLostPointerCapture:
													guideDrag.handleHudBarPointerUp,
												onKeyDown: guideDrag.handleHudBarKeyDown,
												onDoubleClick: guideDrag.resetHudPosition,
											}}
											permission={memojiPermission}
											memojiReady={memojiGuideReady}
											memojiIssue={
												memojiSourceBlack
													? t("recording.memojiMirrorBlack")
													: t(
															memojiSetupIssue ??
																"recording.memojiWaiting",
														)
											}
											sourceSelected={hasSelectedSource}
											sourceName={selectedSource}
											microphoneEnabled={microphoneEnabled}
											onToggleMicrophone={() =>
												setMicrophoneEnabled(!microphoneEnabled)
											}
											onConnect={() => {
												beginInteractiveHudAction();
												requestOpen("memoji");
											}}
											onChooseSource={() => {
												beginInteractiveHudAction();
												requestOpen("sources");
											}}
											onRecord={() => void toggleRecording()}
											onCollapse={collapseMemojiGuide}
											onRefreshPermissions={refreshMemojiPermission}
										/>
									</div>
								</div>
							) : (
								<button
									type="button"
									className="pointer-events-auto mb-2 rounded-full border border-[var(--launch-border)] bg-[var(--launch-surface)] px-4 py-2 text-xs font-semibold text-[var(--launch-text)] shadow-lg"
									data-hud-interactive
									onClick={openMemojiGuide}
								>
									查看拟我录屏新手指引
								</button>
							))}
					</div>
				</div>
			</div>
		</HudInteractionContext.Provider>
	);
}
