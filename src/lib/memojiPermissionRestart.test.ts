import { afterEach, describe, expect, it, vi } from "vitest";
import {
	clearMemojiPermissionRelaunchRequirement,
	getMemojiPermissionContinueAction,
	getMemojiPermissionRelaunchRequirement,
	markMemojiPermissionRequiresRelaunch,
} from "./memojiPermissionRestart";

function memoryStorage(): Storage {
	const values = new Map<string, string>();
	return {
		get length() {
			return values.size;
		},
		clear: () => values.clear(),
		getItem: (key) => values.get(key) ?? null,
		key: (index) => [...values.keys()][index] ?? null,
		removeItem: (key) => {
			values.delete(key);
		},
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
}

afterEach(() => vi.unstubAllGlobals());

describe("Memoji permission relaunch requirement", () => {
	it("holds the guide at the permission step for the current app session", () => {
		vi.stubGlobal("window", {
			localStorage: memoryStorage(),
			sessionStorage: memoryStorage(),
		});
		markMemojiPermissionRequiresRelaunch("screen");
		expect(getMemojiPermissionRelaunchRequirement()).toBe("screen");
	});

	it("clears the prompt after the app restarts into a new session", () => {
		const local = memoryStorage();
		const session = memoryStorage();
		vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
		markMemojiPermissionRequiresRelaunch("accessibility");
		session.clear();
		expect(getMemojiPermissionRelaunchRequirement()).toBeNull();
		expect(local.getItem("memoji.permission-relaunch-required")).toBeNull();
	});

	it("clears the pending restart when the user confirms an already enabled permission", () => {
		const local = memoryStorage();
		const session = memoryStorage();
		vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
		markMemojiPermissionRequiresRelaunch("accessibility");
		clearMemojiPermissionRelaunchRequirement();
		expect(getMemojiPermissionRelaunchRequirement()).toBeNull();
		expect(local.length).toBe(0);
		expect(session.length).toBe(0);
	});

	it("relaunches only after screen recording permission is confirmed", () => {
		expect(
			getMemojiPermissionContinueAction({
				permission: "screen",
				screenStatus: "denied",
				accessibilityTrusted: true,
			}),
		).toBe("open-settings");
		expect(
			getMemojiPermissionContinueAction({
				permission: "screen",
				screenStatus: "granted",
				accessibilityTrusted: false,
			}),
		).toBe("relaunch");
	});

	it("continues immediately when accessibility permission is active", () => {
		expect(
			getMemojiPermissionContinueAction({
				permission: "accessibility",
				screenStatus: "granted",
				accessibilityTrusted: true,
			}),
		).toBe("continue");
		expect(
			getMemojiPermissionContinueAction({
				permission: "accessibility",
				screenStatus: "granted",
				accessibilityTrusted: false,
			}),
		).toBe("open-settings");
	});
});
