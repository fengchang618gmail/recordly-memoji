import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { getNativeArchTag, resolveUnpackedAppPath } from "../paths/binaries";

export type WiredMemojiPreviewStatus =
	| "ready"
	| "recovering"
	| "no-device"
	| "multiple-devices"
	| "device-unavailable";

const WIRED_PREVIEW_TITLE = "iPhone 有线预览";
let preview: ChildProcessWithoutNullStreams | null = null;
let previewReady = false;
let preparing: Promise<WiredMemojiPreviewStatus> | null = null;

export function isWiredMemojiWindow(source: { processId?: number; windowTitle?: string }) {
	return Boolean(
		preview?.pid &&
			source.processId === preview.pid &&
			source.windowTitle === WIRED_PREVIEW_TITLE,
	);
}

export function stopWiredMemojiPreview() {
	preview?.kill();
	preview = null;
	previewReady = false;
}

export function isWiredMemojiWindowReady(source: { processId?: number; windowTitle?: string }) {
	return previewReady && isWiredMemojiWindow(source);
}

export function getWiredMemojiSignal(processId: number): "ready" | "recovering" | "disconnected" {
	if (!preview?.pid || preview.pid !== processId) return "disconnected";
	return previewReady ? "ready" : "recovering";
}

export function prepareWiredMemojiPreview(): Promise<WiredMemojiPreviewStatus> {
	if (preparing) return preparing;
	if (preview?.pid) return Promise.resolve(previewReady ? "ready" : "recovering");

	preparing = new Promise<WiredMemojiPreviewStatus>((resolve) => {
		const executable = resolveUnpackedAppPath(
			"electron",
			"native",
			"bin",
			getNativeArchTag(),
			"recordly-wired-memoji",
		);
		const child = spawn(executable, [], { stdio: ["pipe", "pipe", "pipe"] });
		preview = child;
		let pending = "";
		let settled = false;
		const finish = (status: WiredMemojiPreviewStatus) => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			if (status !== "ready" && preview === child) stopWiredMemojiPreview();
			resolve(status);
		};
		const onOutput = (chunk: Buffer) => {
			const lines = (pending + chunk.toString()).split("\n");
			pending = lines.pop() ?? "";
			for (const line of lines) {
				if (preview !== child) break;
				const status = line.trim();
				if (status === "recovering") {
					previewReady = false;
					continue;
				}
				previewReady = status === "ready";
				finish(
					status === "ready" || status === "no-device" || status === "multiple-devices"
						? status
						: "device-unavailable",
				);
			}
		};
		const timeout = setTimeout(() => finish("device-unavailable"), 18000);
		child.stdout.on("data", onOutput);
		child.stderr.resume();
		child.once("error", () => finish("device-unavailable"));
		child.once("exit", () => {
			if (preview === child) {
				preview = null;
				previewReady = false;
			}
			finish("device-unavailable");
		});
	}).finally(() => {
		preparing = null;
	});

	return preparing;
}
