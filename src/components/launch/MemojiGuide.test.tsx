import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MemojiGuide } from "./MemojiGuide";
import type { MemojiPermissionState } from "./memojiGuideState";

function renderGuide(permission: MemojiPermissionState) {
	return renderToStaticMarkup(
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
			onRefreshPermissions={vi.fn()}
		/>,
	);
}

function buttonLabels(html: string) {
	return [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
		match[1].trim().replace(/<svg[\s\S]*?<\/svg>/g, ""),
	);
}

describe("Memoji permission instructions", () => {
	it.each([
		"screen",
		"accessibility",
	] as const)("explains the complete setup before opening %s settings", (permission) => {
		const html = renderGuide(permission);
		expect(html).toContain("找到「拟我录屏」，打开它旁边的开关");
		expect(html).toContain("回到本应用，点击「已开启，下一步」继续");
		expect(buttonLabels(html)[2]).toBe(
			permission === "screen" ? "打开屏幕录制设置" : "打开辅助功能设置",
		);
	});

	it.each([
		"restart-screen",
		"restart-accessibility",
	] as const)("makes restarting the main action in %s instead of opening settings again", (permission) => {
		const html = renderGuide(permission);
		expect(html).toContain(
			permission === "restart-screen" ? "确认屏幕录制权限，继续" : "确认辅助功能权限，继续",
		);
		expect(html).toContain("已开启，下一步");
		expect(html).toContain(permission === "restart-screen" ? "重新打开应用" : "无需重启应用");
		expect(buttonLabels(html)).toEqual(["拖动引导", "收起指引", "已开启，下一步"]);
	});

	it("distinguishes screen recording from the audio-only section", () => {
		expect(renderGuide("screen")).toContain("下方「仅系统录音」无需设置");
	});

	it("offers the iPhone step once permissions are ready", () => {
		const html = renderGuide("ready");
		expect(html).toContain("2. 连 iPhone");
		expect(buttonLabels(html)).toEqual(["拖动引导", "收起指引", "检查 iPhone 连接"]);
	});
});
