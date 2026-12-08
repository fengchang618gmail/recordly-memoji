import { afterEach, expect, it, vi } from "vitest";
import {
	findAutomaticMemojiMirror,
	isQuickTimeRecordingTitle,
	isQuickTimeWindow,
} from "@/lib/memojiWindow";
import { acquireMemojiMirrorStream, watchMemojiRecording } from "./memojiCapture";

const selection = { windowId: 42, processId: 321 };
const source = {
	...selection,
	captureId: "window:42:0",
	title: "录影",
	thumbnail: null,
	width: 400,
	height: 840,
};
const rearCameraWindow = { ...source, width: 427, height: 240 };

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function mockCapture({ deliverFrame = true, black = false } = {}) {
	const stop = vi.fn();
	const stream = { getTracks: () => [{ stop }] };
	const getUserMedia = vi.fn(async () => stream);
	const getMemojiMirrors = vi.fn(async () => [source]);
	const pixels = new Uint8ClampedArray(40 * 40 * 4).fill(black ? 0 : 192);
	const video = {
		srcObject: null,
		readyState: deliverFrame ? 2 : 0,
		videoWidth: 350,
		videoHeight: 758,
		onloadeddata: null as (() => void) | null,
		pause: vi.fn(),
		play: async () => {
			if (deliverFrame) video.onloadeddata?.();
		},
	};
	const canvas = {
		getContext: () => ({ drawImage: vi.fn(), getImageData: () => ({ data: pixels }) }),
	};
	vi.stubGlobal("window", { electronAPI: { getMemojiMirrors } });
	vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
	vi.stubGlobal("document", {
		createElement: (tag: string) => (tag === "video" ? video : canvas),
	});
	return { stream, stop, getUserMedia, getMemojiMirrors, video, pixels };
}

it("recognizes English and both Chinese QuickTime recording titles", () => {
	for (const title of ["New Movie Recording", "录影", "新建录影", "影片錄製", "新增影片錄製"]) {
		expect(isQuickTimeRecordingTitle(title)).toBe(true);
	}
	expect(isQuickTimeRecordingTitle("Screen Recording")).toBe(false);
	expect(isQuickTimeRecordingTitle("My Movie Recording.mp4")).toBe(false);
	expect(isQuickTimeWindow({ bundleId: "com.apple.QuickTimePlayerX" })).toBe(true);
	expect(isQuickTimeWindow({ bundleId: "other.quicktime" })).toBe(false);
});

it("uses Electron's capture ID for the selected QuickTime window and waits for video", async () => {
	const { stream, getUserMedia, video } = mockCapture();
	await expect(acquireMemojiMirrorStream(selection)).resolves.toBe(stream);
	expect(getUserMedia).toHaveBeenCalledWith({
		audio: false,
		video: {
			mandatory: expect.objectContaining({
				chromeMediaSource: "desktop",
				chromeMediaSourceId: source.captureId,
			}),
		},
	});
	expect(video.srcObject).toBeNull();
});

it("reuses a live matching preview for the recording without reopening the window capture", async () => {
	const { stream, getUserMedia } = mockCapture();
	const preview = {
		getVideoTracks: () => [{ readyState: "live", muted: false }],
		clone: vi.fn(() => stream),
	};
	await expect(
		acquireMemojiMirrorStream(selection, {
			selection,
			stream: preview as unknown as MediaStream,
		}),
	).resolves.toBe(stream);
	expect(preview.clone).toHaveBeenCalledOnce();
	expect(getUserMedia).not.toHaveBeenCalled();
});

it("automatically selects a single portrait movie preview and ignores the rear-camera window", () => {
	expect(findAutomaticMemojiMirror([rearCameraWindow])).toBeNull();
	expect(findAutomaticMemojiMirror([{ ...source, title: "portrait-video.mov" }])).toBeNull();
	expect(findAutomaticMemojiMirror([source, rearCameraWindow])).toEqual({
		...selection,
		requirePortrait: true,
	});
	expect(findAutomaticMemojiMirror([source, { ...source, windowId: 43 }])).toBeNull();
});

it("rejects an automatically selected mirror that has switched to landscape", async () => {
	const { getUserMedia, getMemojiMirrors } = mockCapture();
	getMemojiMirrors.mockResolvedValueOnce([rearCameraWindow]);
	await expect(
		acquireMemojiMirrorStream({ ...selection, requirePortrait: true }),
	).rejects.toMatchObject({
		reason: "memojiMirrorUnavailable",
	});
	expect(getUserMedia).not.toHaveBeenCalled();
});

it("does not substitute another window or reuse an ID from a different process", async () => {
	const { getUserMedia, getMemojiMirrors } = mockCapture();
	await expect(acquireMemojiMirrorStream()).rejects.toMatchObject({
		reason: "memojiMirrorUnavailable",
	});
	getMemojiMirrors.mockResolvedValueOnce([{ ...source, processId: 500 }]);
	await expect(acquireMemojiMirrorStream(selection)).rejects.toMatchObject({
		reason: "memojiMirrorUnavailable",
	});
	expect(getUserMedia).not.toHaveBeenCalled();
});

it("closes the stream when the selected source sends no video frames", async () => {
	vi.useFakeTimers();
	vi.spyOn(console, "warn").mockImplementationOnce(() => {});
	const { stop, video } = mockCapture({ deliverFrame: false });
	const failure = expect(acquireMemojiMirrorStream(selection)).rejects.toMatchObject({
		reason: "memojiCaptureFailed",
	});
	await vi.runAllTimersAsync();
	await failure;
	expect(stop).toHaveBeenCalledOnce();
	expect(video.srcObject).toBeNull();
});

it("does not start when QuickTime delivers video frames containing only black", async () => {
	vi.useFakeTimers();
	const { stop } = mockCapture({ black: true });
	const failure = expect(acquireMemojiMirrorStream(selection)).rejects.toMatchObject({
		reason: "memojiMirrorBlack",
	});
	await vi.runAllTimersAsync();
	await failure;
	expect(stop).toHaveBeenCalledOnce();
});

it("warns once when a running take goes black, then reports recovery", () => {
	vi.useFakeTimers();
	const { stream, video, pixels } = mockCapture({ black: true });
	const recorder = Object.assign(new EventTarget(), { state: "paused" });
	const onSignal = vi.fn();
	watchMemojiRecording(
		stream as unknown as MediaStream,
		recorder as unknown as MediaRecorder,
		onSignal,
	);
	vi.advanceTimersByTime(3000);
	expect(onSignal).not.toHaveBeenCalled();
	recorder.state = "recording";
	vi.advanceTimersByTime(1500);
	expect(onSignal).not.toHaveBeenCalled();
	vi.advanceTimersByTime(2500);
	expect(onSignal.mock.calls).toEqual([[false]]);
	pixels.fill(192);
	vi.advanceTimersByTime(500);
	expect(onSignal.mock.calls).toEqual([[false], [true]]);
	recorder.dispatchEvent(new Event("stop"));
	expect(video.srcObject).toBeNull();
	expect(vi.getTimerCount()).toBe(0);
});
