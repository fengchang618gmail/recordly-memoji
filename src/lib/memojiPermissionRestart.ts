const REQUIRED_PERMISSION_KEY = "memoji.permission-relaunch-required";
const CURRENT_SESSION_KEY = "memoji.permission-relaunch-required.current-session";

export type MemojiRestartPermission = "screen" | "accessibility";

export function getMemojiPermissionContinueAction({
	permission,
	screenStatus,
	accessibilityTrusted,
}: {
	permission: MemojiRestartPermission;
	screenStatus: string;
	accessibilityTrusted: boolean;
}): "open-settings" | "relaunch" | "continue" {
	if (permission === "screen") return screenStatus === "granted" ? "relaunch" : "open-settings";
	return accessibilityTrusted ? "continue" : "open-settings";
}

export function markMemojiPermissionRequiresRelaunch(permission: MemojiRestartPermission) {
	try {
		window.localStorage.setItem(REQUIRED_PERMISSION_KEY, permission);
		window.sessionStorage.setItem(CURRENT_SESSION_KEY, "1");
	} catch {
		// Permission checks still protect recording when storage is unavailable.
	}
}

export function clearMemojiPermissionRelaunchRequirement() {
	try {
		window.localStorage.removeItem(REQUIRED_PERMISSION_KEY);
		window.sessionStorage.removeItem(CURRENT_SESSION_KEY);
	} catch {
		// The next permission check still controls whether recording is allowed.
	}
}

export function getMemojiPermissionRelaunchRequirement(): MemojiRestartPermission | null {
	try {
		const required = window.localStorage.getItem(REQUIRED_PERMISSION_KEY);
		if (required !== "screen" && required !== "accessibility") return null;
		if (window.sessionStorage.getItem(CURRENT_SESSION_KEY) === "1") return required;
		window.localStorage.removeItem(REQUIRED_PERMISSION_KEY);
	} catch {
		return null;
	}
	return null;
}
