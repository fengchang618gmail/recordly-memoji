import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	openPath: vi.fn(async () => ""),
	openExternal: vi.fn(async () => undefined),
	showMessageBox: vi.fn(async () => ({ response: 0 })),
	trusted: vi.fn(() => false),
	relaunch: vi.fn(),
	quit: vi.fn(),
	getAllWindows: vi.fn(() => [] as { webContents: { getURL: () => string } }[]),
	isMemoji: true,
}));

vi.mock("electron", () => ({
	ipcMain: {
		handle: (name: string, handler: (...args: unknown[]) => unknown) =>
			mocks.handlers.set(name, handler),
	},
	shell: { openPath: mocks.openPath, openExternal: mocks.openExternal },
	systemPreferences: { isTrustedAccessibilityClient: mocks.trusted },
	dialog: { showMessageBox: mocks.showMessageBox },
	app: { isPackaged: true, relaunch: mocks.relaunch, quit: mocks.quit },
	BrowserWindow: { getAllWindows: mocks.getAllWindows },
}));
vi.mock("../utils", () => ({ getMacPrivacySettingsUrl: (name: string) => `settings://${name}` }));
vi.mock("../../appPaths", () => ({
	get IS_MEMOJI_PROTOTYPE() {
		return mocks.isMemoji;
	},
}));
vi.mock("../recording/wiredMemoji", () => ({
	prepareWiredMemojiPreview: vi.fn(async () => "ready"),
}));

import * as state from "../state";
import { registerPermissionHandlers } from "./permissions";

const originalPlatform = process.platform;

beforeEach(() => {
	vi.clearAllMocks();
	vi.useFakeTimers();
	mocks.handlers.clear();
	mocks.isMemoji = true;
	mocks.showMessageBox.mockResolvedValue({ response: 0 });
	mocks.openExternal.mockResolvedValue(undefined);
	mocks.getAllWindows.mockReturnValue([]);
	mocks.relaunch.mockReset();
	state.setNativeScreenRecordingActive(false);
	state.setFfmpegScreenRecordingActive(false);
	state.setWindowsNativeCaptureActive(false);
	state.setCountdownInProgress(false);
	Object.defineProperty(process, "platform", { value: "darwin" });
	registerPermissionHandlers();
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	Object.defineProperty(process, "platform", { value: originalPlatform });
});

it("opens only the system QuickTime app on macOS", async () => {
	expect(await mocks.handlers.get("open-quicktime-player")!()).toEqual({ success: true });
	expect(mocks.openPath).toHaveBeenCalledExactlyOnceWith(
		"/System/Applications/QuickTime Player.app",
	);
	Object.defineProperty(process, "platform", { value: "win32" });
	expect(await mocks.handlers.get("open-quicktime-player")!()).toMatchObject({ success: false });
	expect(mocks.openPath).toHaveBeenCalledTimes(1);
});

it("limits wired preview preparation to macOS", async () => {
	expect(await mocks.handlers.get("prepare-wired-memoji-preview")!()).toBe("ready");
	Object.defineProperty(process, "platform", { value: "win32" });
	expect(await mocks.handlers.get("prepare-wired-memoji-preview")!()).toBe("device-unavailable");
});

it.each([
	"screen",
	"accessibility",
])("opens %s settings without a blocking dialog", async (permission) => {
	expect(await mocks.handlers.get("setup-memoji-permission")!(null, permission)).toEqual({
		success: true,
		openedSettings: true,
	});
	expect(mocks.showMessageBox).not.toHaveBeenCalled();
	expect(mocks.openExternal).toHaveBeenCalledWith(`settings://${permission}`);
	if (permission === "accessibility") expect(mocks.trusted).toHaveBeenCalledWith(true);
});

it("reports settings failures without claiming they opened", async () => {
	mocks.openExternal.mockRejectedValueOnce(new Error("unavailable"));
	expect(await mocks.handlers.get("setup-memoji-permission")!(null, "screen")).toMatchObject({
		success: false,
		error: expect.stringContaining("⌘Q"),
	});
});

it("rejects invalid permission names and non-Memoji builds", async () => {
	expect(await mocks.handlers.get("setup-memoji-permission")!(null, "camera")).toMatchObject({
		success: false,
	});
	mocks.isMemoji = false;
	expect(await mocks.handlers.get("setup-memoji-permission")!(null, "screen")).toMatchObject({
		success: false,
	});
	expect(await mocks.handlers.get("relaunch-memoji-after-permissions")!()).toMatchObject({
		success: false,
	});
	expect(mocks.showMessageBox).not.toHaveBeenCalled();
	expect(mocks.relaunch).not.toHaveBeenCalled();
});

it("schedules one relaunch and quits only after returning a success response", () => {
	const restart = mocks.handlers.get("relaunch-memoji-after-permissions")!;
	expect(restart()).toEqual({ success: true });
	expect(restart()).toEqual({ success: true });
	expect(mocks.relaunch).toHaveBeenCalledTimes(1);
	expect(mocks.quit).not.toHaveBeenCalled();
	vi.runAllTimers();
	expect(mocks.quit).toHaveBeenCalledTimes(1);
});

it.each([
	["native recording", state.setNativeScreenRecordingActive],
	["FFmpeg recording", state.setFfmpegScreenRecordingActive],
	["Windows recording", state.setWindowsNativeCaptureActive],
	["countdown", state.setCountdownInProgress],
] as const)("does not relaunch during %s", (_, setActive) => {
	setActive(true);
	expect(mocks.handlers.get("relaunch-memoji-after-permissions")!()).toMatchObject({
		success: false,
	});
	expect(mocks.relaunch).not.toHaveBeenCalled();
});

it("requires saving and closing an editor before relaunching", () => {
	mocks.getAllWindows.mockReturnValue([
		{ webContents: { getURL: () => "http://localhost/?windowType=editor" } },
	]);
	expect(mocks.handlers.get("relaunch-memoji-after-permissions")!()).toMatchObject({
		success: false,
		error: expect.stringContaining("保存并关闭编辑器"),
	});
	expect(mocks.relaunch).not.toHaveBeenCalled();
});

it("offers manual recovery if scheduling the relaunch fails", () => {
	mocks.relaunch.mockImplementationOnce(() => {
		throw new Error("failed");
	});
	expect(mocks.handlers.get("relaunch-memoji-after-permissions")!()).toMatchObject({
		success: false,
		error: expect.stringContaining("⌘Q"),
	});
	vi.runAllTimers();
	expect(mocks.quit).not.toHaveBeenCalled();
});
