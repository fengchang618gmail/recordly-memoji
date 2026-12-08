type CursorPermissionAPI = Pick<
	Window["electronAPI"],
	| "getAccessibilityPermissionStatus"
	| "requestAccessibilityPermission"
	| "openAccessibilityPreferences"
>;

// Both ordinary and Memoji recordings need this before starting click telemetry.
export async function ensureCursorTrackingPermission(
	api: CursorPermissionAPI,
	notifyMissing: () => void,
): Promise<boolean> {
	const permission = await api.getAccessibilityPermissionStatus();
	if (permission.success && permission.trusted) return true;

	const requested = await api.requestAccessibilityPermission();
	if (requested.success && requested.trusted) return true;

	await api.openAccessibilityPreferences();
	notifyMissing();
	return false;
}
