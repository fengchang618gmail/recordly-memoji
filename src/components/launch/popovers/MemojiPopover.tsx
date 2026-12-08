import { ArrowClockwiseIcon, FilmSlateIcon, GearIcon } from "@phosphor-icons/react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { useScopedT } from "@/contexts/I18nContext";
import { acquireMemojiMirrorStream, MemojiCaptureError } from "@/hooks/memojiCapture";
import {
	isQuickTimeRecordingTitle,
	isSameMemojiMirror,
	type MemojiMirrorSelection,
	type MemojiMirrorSource,
} from "@/lib/memojiWindow";
import { useLaunchPopoverCoordinator } from "./LaunchPopoverCoordinator";
import { DropdownItem, HudPopover } from "./PopoverScaffold";

const POPOVER_ID = "memoji";

export function MemojiPopover({
	trigger,
	selection,
	onConnect,
}: {
	trigger: ReactElement;
	selection: MemojiMirrorSelection | null;
	onConnect: (selection: MemojiMirrorSelection) => void;
}) {
	const t = useScopedT("launch");
	const { isOpen, requestOpen, requestClose } = useLaunchPopoverCoordinator();
	const open = isOpen(POPOVER_ID);
	const [refresh, setRefresh] = useState(0);
	const [sources, setSources] = useState<MemojiMirrorSource[]>([]);
	const [loading, setLoading] = useState(true);
	const [needsPermission, setNeedsPermission] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [connecting, setConnecting] = useState(false);
	const pendingConnection = useRef<AbortController | null>(null);

	useEffect(() => {
		if (!open) return;
		let active = true;
		setLoading(true);
		setSources([]);
		setError(null);
		setNeedsPermission(false);
		setConnecting(false);

		void (async () => {
			try {
				const permission = await window.electronAPI.getScreenRecordingPermissionStatus();
				if (!active) return;
				if (permission.status !== "granted") {
					setNeedsPermission(true);
					return;
				}
				const windows = await window.electronAPI.getMemojiMirrors(true);
				if (active) {
					setSources(
						windows.sort(
							(a, b) =>
								Number(isQuickTimeRecordingTitle(b.title)) -
								Number(isQuickTimeRecordingTitle(a.title)),
						),
					);
				}
			} catch {
				if (active) setError("memojiCaptureFailed");
			} finally {
				if (active) setLoading(false);
			}
		})();

		return () => {
			active = false;
			pendingConnection.current?.abort();
			pendingConnection.current = null;
		};
	}, [open, refresh]);

	const connect = async ({ windowId, processId, transport }: MemojiMirrorSource) => {
		if (pendingConnection.current) return;
		const request = new AbortController();
		pendingConnection.current = request;
		setConnecting(true);
		setError(null);
		try {
			const selected = { windowId, processId, transport };
			const stream = await acquireMemojiMirrorStream(selected);
			stream.getTracks().forEach((track) => track.stop());
			if (request.signal.aborted) return;
			onConnect(selected);
			requestClose(POPOVER_ID);
		} catch (captureError) {
			if (!request.signal.aborted) {
				setError(
					captureError instanceof MemojiCaptureError
						? captureError.reason
						: "memojiCaptureFailed",
				);
			}
		} finally {
			if (pendingConnection.current === request) {
				pendingConnection.current = null;
				setConnecting(false);
			}
		}
	};

	return (
		<HudPopover
			open={open}
			onOpenChange={(nextOpen) => {
				if (nextOpen) requestOpen(POPOVER_ID);
				else requestClose(POPOVER_ID);
			}}
			trigger={trigger}
		>
			<div className="px-3 pb-2 pt-2 text-xs whitespace-normal text-[var(--launch-text)]">
				<div className="font-semibold">{t("recording.memojiSetupTitle")}</div>
				<p className="mt-1.5 leading-relaxed text-[var(--launch-text-muted)]">
					{t(
						needsPermission
							? "recording.memojiPermission"
							: "recording.memojiSetupDescription",
					)}
				</p>
				{error && (
					<p role="alert" className="mt-2 text-[var(--launch-text)]">
						{t(`recording.${error}`)} {t("recording.memojiCaptureFailedDescription")}
					</p>
				)}
				{!needsPermission && (loading || connecting || sources.length === 0) && (
					<p role="status" className="mt-2">
						{t(
							loading || connecting
								? "recording.memojiChecking"
								: "recording.memojiNoWindows",
						)}
					</p>
				)}
			</div>
			{sources.map((source) => (
				<DropdownItem
					key={source.captureId}
					icon={
						source.thumbnail ? (
							<img
								src={source.thumbnail}
								alt=""
								className="h-10 w-14 rounded object-contain"
							/>
						) : (
							<FilmSlateIcon size={16} />
						)
					}
					selected={selection !== null && isSameMemojiMirror(selection, source)}
					disabled={connecting}
					onClick={() => void connect(source)}
				>
					{source.title || "QuickTime Player"}
				</DropdownItem>
			))}
			{needsPermission ? (
				<DropdownItem
					icon={<GearIcon size={16} />}
					onClick={() => void window.electronAPI.openScreenRecordingPreferences()}
				>
					{t("recording.memojiOpenSettings")}
				</DropdownItem>
			) : (
				<DropdownItem
					icon={<FilmSlateIcon size={16} />}
					disabled={connecting}
					onClick={() => {
						void window.electronAPI
							.openQuickTimePlayer()
							.then((result) => {
								if (!result.success) setError("memojiQuickTimeFailed");
							})
							.catch(() => setError("memojiQuickTimeFailed"));
					}}
				>
					{t("recording.memojiOpenQuickTime")}
				</DropdownItem>
			)}
			<DropdownItem
				icon={<ArrowClockwiseIcon size={16} />}
				disabled={loading || connecting}
				onClick={() => setRefresh((value) => value + 1)}
			>
				{t("recording.memojiRefresh")}
			</DropdownItem>
		</HudPopover>
	);
}
