import { app, BrowserWindow, ipcMain, shell, systemPreferences } from "electron";
import path from "node:path";
import { IS_MEMOJI_PROTOTYPE } from "../../appPaths";
import { getWiredMemojiSignal, prepareWiredMemojiPreview } from "../recording/wiredMemoji";
import * as state from "../state";
import { getMacPrivacySettingsUrl } from "../utils";

export function registerPermissionHandlers() {
	let relaunchPending = false;
	ipcMain.handle("get-memoji-app-bundle-path", () => {
		if (process.platform !== "darwin" || !IS_MEMOJI_PROTOTYPE || !app.isPackaged) {
			return null;
		}
		return path.resolve(process.resourcesPath, "..", "..");
	});
	ipcMain.handle("setup-memoji-permission", async (_, permission: unknown) => {
		if (process.platform !== "darwin" || !IS_MEMOJI_PROTOTYPE) {
			return { success: false, error: "此权限引导仅用于 Mac 版拟我录屏。" };
		}
		if (permission !== "screen" && permission !== "accessibility") {
			return { success: false, error: "无法识别要开启的权限，请重新检查。" };
		}
		try {
			if (permission === "accessibility") {
				// Register this app in the system list before opening its settings page.
				systemPreferences.isTrustedAccessibilityClient(true);
			}
			await shell.openExternal(getMacPrivacySettingsUrl(permission));
			return { success: true, openedSettings: true };
		} catch {
			return {
				success: false,
				error: "没能打开设置。请到「系统设置 → 隐私与安全性」为「拟我录屏」开启权限，再按 ⌘Q 退出后重新打开应用。",
			};
		}
	});
	ipcMain.handle("relaunch-memoji-after-permissions", () => {
		if (process.platform !== "darwin" || !IS_MEMOJI_PROTOTYPE || !app.isPackaged) {
			return { success: false, error: "请按 ⌘Q 退出后重新打开「拟我录屏」。" };
		}
		if (
			state.nativeScreenRecordingActive ||
			state.ffmpegScreenRecordingActive ||
			state.windowsNativeCaptureActive ||
			state.countdownInProgress
		) {
			return { success: false, error: "请先停止录制，保存视频后再重新打开应用。" };
		}
		if (
			BrowserWindow.getAllWindows().some((window) => {
				try {
					return (
						new URL(window.webContents.getURL()).searchParams.get("windowType") ===
						"editor"
					);
				} catch {
					return false;
				}
			})
		) {
			return { success: false, error: "请先保存并关闭编辑器，再重新打开应用。" };
		}
		if (relaunchPending) return { success: true };
		try {
			app.relaunch();
			relaunchPending = true;
			// Let the renderer display the restart message before quitting.
			setTimeout(() => app.quit(), 200);
			return { success: true };
		} catch {
			return {
				success: false,
				error: "未能重新打开应用，请按 ⌘Q 退出后再打开「拟我录屏」。",
			};
		}
	});
	ipcMain.handle("get-wired-memoji-signal", (_, processId: number) =>
		getWiredMemojiSignal(processId),
	);
	ipcMain.handle("prepare-wired-memoji-preview", async () => {
		if (process.platform !== "darwin" || !IS_MEMOJI_PROTOTYPE) return "device-unavailable";
		return prepareWiredMemojiPreview();
	});
	ipcMain.handle("open-external-url", async (_, url: string) => {
		try {
			// Security: only allow http/https URLs to prevent file:// or custom protocol abuse
			const parsed = new URL(url);
			if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
				return { success: false, error: `Blocked non-HTTP URL: ${parsed.protocol}` };
			}
			await shell.openExternal(url);
			return { success: true };
		} catch (error) {
			console.error("Failed to open URL:", error);
			return { success: false, error: String(error) };
		}
	});
	ipcMain.handle("open-quicktime-player", async () => {
		if (process.platform !== "darwin") {
			return { success: false, error: "QuickTime Player is only available on macOS" };
		}
		try {
			const error = await shell.openPath("/System/Applications/QuickTime Player.app");
			return error ? { success: false, error } : { success: true };
		} catch (error) {
			return { success: false, error: String(error) };
		}
	});

	ipcMain.handle("get-accessibility-permission-status", () => {
		if (process.platform !== "darwin") {
			return { success: true, trusted: true, prompted: false };
		}

		return {
			success: true,
			trusted: systemPreferences.isTrustedAccessibilityClient(false),
			prompted: false,
		};
	});

	ipcMain.handle("request-accessibility-permission", () => {
		if (process.platform !== "darwin") {
			return { success: true, trusted: true, prompted: false };
		}

		return {
			success: true,
			trusted: systemPreferences.isTrustedAccessibilityClient(true),
			prompted: true,
		};
	});

	ipcMain.handle("get-screen-recording-permission-status", () => {
		if (process.platform !== "darwin") {
			return { success: true, status: "granted" };
		}

		try {
			return {
				success: true,
				status: systemPreferences.getMediaAccessStatus("screen"),
			};
		} catch (error) {
			console.error("Failed to get screen recording permission status:", error);
			return { success: false, status: "unknown", error: String(error) };
		}
	});

	ipcMain.handle("open-screen-recording-preferences", async () => {
		if (process.platform !== "darwin") {
			return { success: true };
		}

		try {
			await shell.openExternal(getMacPrivacySettingsUrl("screen"));
			return { success: true };
		} catch (error) {
			console.error("Failed to open Screen Recording preferences:", error);
			return { success: false, error: String(error) };
		}
	});

	ipcMain.handle("open-accessibility-preferences", async () => {
		if (process.platform !== "darwin") {
			return { success: true };
		}

		try {
			await shell.openExternal(getMacPrivacySettingsUrl("accessibility"));
			return { success: true };
		} catch (error) {
			console.error("Failed to open Accessibility preferences:", error);
			return { success: false, error: String(error) };
		}
	});
}
