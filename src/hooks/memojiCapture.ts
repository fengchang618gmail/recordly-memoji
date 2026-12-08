import {
	isPortraitMemojiWindow,
	isSameMemojiMirror,
	type MemojiMirrorSelection,
} from "@/lib/memojiWindow";

export const MEMOJI_MIRROR_DEVICE_ID = "recordly:iphone-memoji-mirror";
export const AUTO_START_MEMOJI = import.meta.env.VITE_MEMOJI_PROTOTYPE === "1";

export type MemojiPreviewStream = { selection: MemojiMirrorSelection; stream: MediaStream };

export class MemojiCaptureError extends Error {
	constructor(
		readonly reason:
			| "memojiMirrorUnavailable"
			| "memojiMirrorBlack"
			| "memojiCaptureFailed"
			| "memojiSourceConflict",
	) {
		super(reason);
	}
}

const FRAME_SAMPLE_SIZE = 40;
const SIGNAL_CHECK_INTERVAL_MS = 500;

export function hasMemojiPicture(pixels: Uint8ClampedArray): boolean {
	let visiblePixels = 0;
	for (let index = 0; index < pixels.length; index += 4) {
		if (Math.max(pixels[index], pixels[index + 1], pixels[index + 2]) > 16) {
			visiblePixels += 1;
			if (visiblePixels > pixels.length / 800) return true;
		}
	}
	return false;
}

function createMemojiFrameSampler(stream: MediaStream) {
	const video = document.createElement("video");
	const canvas = document.createElement("canvas");
	canvas.width = FRAME_SAMPLE_SIZE;
	canvas.height = FRAME_SAMPLE_SIZE;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new MemojiCaptureError("memojiCaptureFailed");

	video.muted = true;
	video.playsInline = true;
	video.srcObject = stream;
	return {
		video,
		readPicture() {
			if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
			context.drawImage(video, 0, 0, FRAME_SAMPLE_SIZE, FRAME_SAMPLE_SIZE);
			return hasMemojiPicture(
				context.getImageData(0, 0, FRAME_SAMPLE_SIZE, FRAME_SAMPLE_SIZE).data,
			);
		},
		dispose() {
			video.pause();
			video.srcObject = null;
		},
	};
}

function waitForVideoData(stream: MediaStream): Promise<void> {
	const { video, readPicture, dispose } = createMemojiFrameSampler(stream);
	return new Promise<void>((resolve, reject) => {
		let sawBlackFrame = false;
		let finished = false;
		const finish = (error?: unknown) => {
			if (finished) return;
			finished = true;
			clearTimeout(timeout);
			clearInterval(interval);
			video.onloadeddata = null;
			video.onerror = null;
			dispose();
			if (error) reject(error);
			else resolve();
		};
		const check = () => {
			try {
				const picture = readPicture();
				if (picture === true) finish();
				if (picture === false) sawBlackFrame = true;
			} catch (error) {
				finish(error);
			}
		};
		const timeout = setTimeout(() => {
			finish(
				new MemojiCaptureError(sawBlackFrame ? "memojiMirrorBlack" : "memojiCaptureFailed"),
			);
		}, 4000);
		const interval = setInterval(check, SIGNAL_CHECK_INTERVAL_MS);
		video.onloadeddata = check;
		video.onerror = () => finish(new Error("Could not display the iPhone screen"));
		void video.play().catch(finish);
	});
}

/** Report sustained loss once, and detect when the same source resumes. */
export function watchMemojiRecording(
	stream: MediaStream,
	recorder: MediaRecorder,
	onSignalChanged: (visible: boolean) => void,
) {
	const { video, readPicture, dispose } = createMemojiFrameSampler(stream);
	let consecutiveMissing = 0;
	let hasSignal = true;
	const timer = setInterval(() => {
		if (recorder.state !== "recording") {
			consecutiveMissing = 0;
			return;
		}
		let picture = false;
		try {
			picture = readPicture() === true;
		} catch {
			// A lost capture surface may fail to draw as well as return black.
		}
		consecutiveMissing = picture ? 0 : consecutiveMissing + 1;
		if ((hasSignal && consecutiveMissing >= 4) || (!hasSignal && picture)) {
			hasSignal = picture;
			onSignalChanged(hasSignal);
		}
	}, SIGNAL_CHECK_INTERVAL_MS);
	const stop = () => {
		clearInterval(timer);
		dispose();
		recorder.removeEventListener("stop", stop);
		recorder.removeEventListener("error", stop);
	};
	recorder.addEventListener("stop", stop);
	recorder.addEventListener("error", stop);
	void video.play().catch(() => undefined);
}

/** Revalidate the user's window selection and require a usable frame before returning. */
export async function acquireMemojiMirrorStream(
	selection?: MemojiMirrorSelection | null,
	sharedPreview?: MemojiPreviewStream | null,
): Promise<MediaStream> {
	if (!selection) throw new MemojiCaptureError("memojiMirrorUnavailable");

	let stream: MediaStream | undefined;
	try {
		const sources = await window.electronAPI.getMemojiMirrors();
		const source = sources.find(
			(candidate) =>
				isSameMemojiMirror(selection, candidate) &&
				(!selection.requirePortrait || isPortraitMemojiWindow(candidate)),
		);
		if (!source) throw new MemojiCaptureError("memojiMirrorUnavailable");
		const canSharePreview =
			sharedPreview &&
			isSameMemojiMirror(selection, sharedPreview.selection) &&
			sharedPreview.stream
				.getVideoTracks()
				.some((track) => track.readyState === "live" && !track.muted);
		stream = canSharePreview
			? sharedPreview.stream.clone()
			: await navigator.mediaDevices.getUserMedia({
					audio: false,
					video: {
						mandatory: {
							chromeMediaSource: "desktop",
							chromeMediaSourceId: source.captureId,
							maxWidth: 1920,
							maxHeight: 1920,
							maxFrameRate: 30,
						},
					} as unknown as MediaTrackConstraints,
				});
		await waitForVideoData(stream);
		return stream;
	} catch (error) {
		stream?.getTracks().forEach((track) => track.stop());
		if (error instanceof MemojiCaptureError) throw error;
		console.warn("Could not acquire the iPhone window stream:", error);
		throw new MemojiCaptureError("memojiCaptureFailed");
	}
}
