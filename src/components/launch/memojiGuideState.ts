export type MemojiPermissionState =
	| "checking"
	| "screen"
	| "accessibility"
	| "restart-screen"
	| "restart-accessibility"
	| "ready"
	| "error";

export function getMemojiGuideStep({
	permission,
	memojiReady,
	sourceSelected,
}: {
	permission: MemojiPermissionState;
	memojiReady: boolean;
	sourceSelected: boolean;
}): 0 | 1 | 2 | 3 {
	if (permission !== "ready") return 0;
	if (!memojiReady) return 1;
	if (!sourceSelected) return 2;
	return 3;
}
