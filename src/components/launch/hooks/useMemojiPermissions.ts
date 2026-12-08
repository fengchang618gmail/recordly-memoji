import { useCallback, useEffect, useState } from "react";
import { getMemojiPermissionRelaunchRequirement } from "@/lib/memojiPermissionRestart";
import type { MemojiPermissionState } from "../memojiGuideState";

export function useMemojiPermissions(active: boolean) {
	const [permission, setPermission] = useState<MemojiPermissionState>("checking");
	const refresh = useCallback(
		() => window.dispatchEvent(new Event("memoji-permission-refresh")),
		[],
	);

	useEffect(() => {
		if (!active) return;
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout>;
		const check = async () => {
			try {
				const relaunchRequired = getMemojiPermissionRelaunchRequirement();
				if (relaunchRequired) {
					setPermission(`restart-${relaunchRequired}`);
					return;
				}
				const [screen, accessibility] = await Promise.all([
					window.electronAPI.getScreenRecordingPermissionStatus(),
					window.electronAPI.getAccessibilityPermissionStatus(),
				]);
				if (cancelled) return;
				setPermission(
					!screen.success || !accessibility.success
						? "error"
						: screen.status !== "granted"
							? "screen"
							: accessibility.trusted
								? "ready"
								: "accessibility",
				);
			} catch {
				if (!cancelled) setPermission("error");
			} finally {
				if (!cancelled) timer = setTimeout(check, 2500);
			}
		};
		void check();
		const refreshNow = () => void check();
		window.addEventListener("focus", refreshNow);
		window.addEventListener("memoji-permission-refresh", refreshNow);
		return () => {
			cancelled = true;
			clearTimeout(timer);
			window.removeEventListener("focus", refreshNow);
			window.removeEventListener("memoji-permission-refresh", refreshNow);
		};
	}, [active]);

	return { permission, refresh };
}
