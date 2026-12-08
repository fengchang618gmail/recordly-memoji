import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getMemojiPermissionRelaunchRequirement,
	type MemojiRestartPermission,
	markMemojiPermissionRequiresRelaunch,
} from "@/lib/memojiPermissionRestart";
import { useMemojiPermissions } from "./hooks/useMemojiPermissions";
import { MemojiGuide } from "./MemojiGuide";

function memoryStorage() {
	const values = new Map<string, string>();
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
	};
}

const api = {
	getScreenRecordingPermissionStatus: vi.fn(),
	getAccessibilityPermissionStatus: vi.fn(),
	setupMemojiPermission: vi.fn(),
	relaunchMemojiAfterPermissions: vi.fn(),
};
let renderer: ReactTestRenderer | undefined;

function GuideWithPermissions() {
	const { permission, refresh } = useMemojiPermissions(true);
	return (
		<MemojiGuide
			permission={permission}
			memojiReady={false}
			sourceSelected={false}
			sourceName="测试屏幕"
			microphoneEnabled={false}
			onToggleMicrophone={vi.fn()}
			onConnect={vi.fn()}
			onChooseSource={vi.fn()}
			onRecord={vi.fn()}
			onCollapse={vi.fn()}
			onRefreshPermissions={refresh}
		/>
	);
}

const primary = () => renderer!.root.findAllByType("button")[2];
const content = () => JSON.stringify(renderer!.toJSON());

async function mount(permission?: MemojiRestartPermission) {
	if (permission) markMemojiPermissionRequiresRelaunch(permission);
	await act(async () => {
		renderer = create(<GuideWithPermissions />);
	});
}

async function clickContinue() {
	await act(async () => {
		primary().props.onClick();
	});
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.resetAllMocks();
	vi.stubGlobal(
		"window",
		Object.assign(new EventTarget(), {
			localStorage: memoryStorage(),
			sessionStorage: memoryStorage(),
			electronAPI: api,
		}),
	);
	api.getScreenRecordingPermissionStatus.mockResolvedValue({ success: true, status: "granted" });
	api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: true });
	api.setupMemojiPermission.mockResolvedValue({ success: true, openedSettings: true });
	api.relaunchMemojiAfterPermissions.mockResolvedValue({ success: true });
});

afterEach(() => {
	act(() => renderer?.unmount());
	renderer = undefined;
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("Memoji permission confirmation with live guide state", () => {
	it("opens accessibility settings, rereads authorization, and advances without relaunching", async () => {
		api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: false });
		await mount();
		expect(content()).toContain("打开辅助功能设置");
		await clickContinue();
		expect(api.setupMemojiPermission).toHaveBeenCalledExactlyOnceWith("accessibility");
		expect(content()).toContain("已开启，下一步");
		api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: true });
		await clickContinue();
		expect(content()).toContain("2. 连 iPhone");
		expect(getMemojiPermissionRelaunchRequirement()).toBeNull();
		expect(api.relaunchMemojiAfterPermissions).not.toHaveBeenCalled();
	});

	it("rereads screen permission before requesting one relaunch", async () => {
		await mount("screen");
		await clickContinue();
		expect(api.getScreenRecordingPermissionStatus).toHaveBeenCalledTimes(1);
		expect(api.relaunchMemojiAfterPermissions).toHaveBeenCalledTimes(1);
		expect(getMemojiPermissionRelaunchRequirement()).toBeNull();
		expect(primary().props.disabled).toBe(true);
		expect(content()).toContain("正在退出并重新打开");
		await clickContinue();
		expect(api.relaunchMemojiAfterPermissions).toHaveBeenCalledTimes(1);
		expect(api.setupMemojiPermission).not.toHaveBeenCalled();
	});

	it.each([
		"screen",
		"accessibility",
	] as const)("keeps the %s retry available until permission is granted", async (permission) => {
		api.getScreenRecordingPermissionStatus.mockResolvedValue({
			success: true,
			status: "denied",
		});
		api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: false });
		await mount(permission);
		await clickContinue();
		expect(content()).toContain("系统还没有确认");
		expect(content()).toContain("已开启，下一步");
		expect(primary().props.disabled).toBe(false);
		expect(getMemojiPermissionRelaunchRequirement()).toBe(permission);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5000);
		});
		expect(content()).toContain("已开启，下一步");
		api.getScreenRecordingPermissionStatus.mockResolvedValue({
			success: true,
			status: "granted",
		});
		api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: true });
		await clickContinue();
		expect(api.setupMemojiPermission).not.toHaveBeenCalled();
		if (permission === "screen") {
			expect(api.relaunchMemojiAfterPermissions).toHaveBeenCalledTimes(1);
		} else {
			expect(content()).toContain("2. 连 iPhone");
			expect(api.relaunchMemojiAfterPermissions).not.toHaveBeenCalled();
		}
	});

	it.each([
		"screen",
		"accessibility",
	] as const)("preserves a retry after the %s status read fails", async (permission) => {
		const readStatus =
			permission === "screen"
				? api.getScreenRecordingPermissionStatus
				: api.getAccessibilityPermissionStatus;
		readStatus.mockResolvedValue({ success: false, status: "unknown", trusted: false });
		await mount(permission);
		await clickContinue();
		expect(content()).toContain("暂时读不到");
		expect(getMemojiPermissionRelaunchRequirement()).toBe(permission);
		expect(primary().props.disabled).toBe(false);
		expect(api.relaunchMemojiAfterPermissions).not.toHaveBeenCalled();
		expect(api.setupMemojiPermission).not.toHaveBeenCalled();
	});

	it("retains the screen confirmation when relaunch is blocked by unsaved work", async () => {
		api.relaunchMemojiAfterPermissions.mockResolvedValue({
			success: false,
			error: "请先保存并关闭编辑器",
		});
		await mount("screen");
		await clickContinue();
		expect(content()).toContain("请先保存并关闭编辑器");
		expect(getMemojiPermissionRelaunchRequirement()).toBe("screen");
		expect(primary().props.disabled).toBe(false);
		expect(content()).toContain("已开启，下一步");
	});

	it("checks remaining accessibility authorization in a fresh app session", async () => {
		api.getAccessibilityPermissionStatus.mockResolvedValue({ success: true, trusted: false });
		await mount();
		expect(content()).toContain("打开辅助功能设置");
		expect(api.relaunchMemojiAfterPermissions).not.toHaveBeenCalled();
	});
});
