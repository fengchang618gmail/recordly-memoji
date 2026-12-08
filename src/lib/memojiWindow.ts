export type MemojiMirrorSelection = {
	windowId: number;
	processId: number;
	requirePortrait?: boolean;
	transport?: "usb";
};

export type MemojiMirrorSource = Omit<MemojiMirrorSelection, "requirePortrait"> & {
	captureId: string;
	title: string;
	thumbnail: string | null;
	width?: number;
	height?: number;
};

const QUICKTIME_BUNDLE_ID = "com.apple.QuickTimePlayerX";
const RECORDING_WINDOW_TITLE =
	/^(?:new movie recording|movie recording|(?:新建)?(?:录影|影片录制|电影录制)|(?:新增)?影片錄製)$/i;

export function isQuickTimeWindow(source: { bundleId?: string }) {
	return source.bundleId === QUICKTIME_BUNDLE_ID;
}

export function isQuickTimeRecordingTitle(title: string) {
	return RECORDING_WINDOW_TITLE.test(title.trim().replace(/\s+/g, " "));
}

export function isSameMemojiMirror(a: MemojiMirrorSelection, b: MemojiMirrorSelection) {
	return a.windowId === b.windowId && a.processId === b.processId;
}

export function isPortraitMemojiWindow({
	width = 0,
	height = 0,
}: {
	width?: number;
	height?: number;
}) {
	return width > 0 && height >= width * 1.2;
}

export function findAutomaticMemojiMirror(sources: MemojiMirrorSource[]) {
	const portraitSources = sources.filter(
		(source) =>
			(source.transport === "usb" || isQuickTimeRecordingTitle(source.title)) &&
			isPortraitMemojiWindow(source),
	);
	const wiredSources = portraitSources.filter((source) => source.transport === "usb");
	const candidates = wiredSources.length ? wiredSources : portraitSources;
	if (candidates.length !== 1) return null;
	const [{ windowId, processId, transport }] = candidates;
	return {
		windowId,
		processId,
		requirePortrait: true,
		...(transport ? { transport } : {}),
	} satisfies MemojiMirrorSelection;
}
