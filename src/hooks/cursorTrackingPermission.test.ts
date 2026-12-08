import { describe, expect, it, vi } from "vitest";
import { ensureCursorTrackingPermission } from "./cursorTrackingPermission";

function permissionAPI(trusted: boolean) {
	return {
		getAccessibilityPermissionStatus: vi.fn(async () => ({
			success: true,
			trusted,
			prompted: false,
		})),
		requestAccessibilityPermission: vi.fn(async () => ({
			success: true,
			trusted: false,
			prompted: true,
		})),
		openAccessibilityPreferences: vi.fn(async () => ({ success: true })),
	};
}

describe("cursor tracking permission before recording", () => {
	it("allows recording when already authorized without prompting again", async () => {
		const api = permissionAPI(true);
		const notify = vi.fn();
		expect(await ensureCursorTrackingPermission(api, notify)).toBe(true);
		expect(api.requestAccessibilityPermission).not.toHaveBeenCalled();
		expect(api.openAccessibilityPreferences).not.toHaveBeenCalled();
		expect(notify).not.toHaveBeenCalled();
	});

	it("blocks recording and explains missing permission before clicks are lost", async () => {
		const api = permissionAPI(false);
		const notify = vi.fn();
		expect(await ensureCursorTrackingPermission(api, notify)).toBe(false);
		expect(api.requestAccessibilityPermission).toHaveBeenCalledOnce();
		expect(api.openAccessibilityPreferences).toHaveBeenCalledOnce();
		expect(notify).toHaveBeenCalledOnce();
	});

	it("allows recording if authorization succeeds during the request", async () => {
		const api = permissionAPI(false);
		api.requestAccessibilityPermission.mockResolvedValue({
			success: true,
			trusted: true,
			prompted: true,
		});
		const notify = vi.fn();
		expect(await ensureCursorTrackingPermission(api, notify)).toBe(true);
		expect(api.openAccessibilityPreferences).not.toHaveBeenCalled();
		expect(notify).not.toHaveBeenCalled();
	});

	it("does not accept a failed status response as authorization", async () => {
		const api = permissionAPI(true);
		api.getAccessibilityPermissionStatus.mockResolvedValue({
			success: false,
			trusted: true,
			prompted: false,
		});
		expect(await ensureCursorTrackingPermission(api, vi.fn())).toBe(false);
		expect(api.openAccessibilityPreferences).toHaveBeenCalledOnce();
	});
});
