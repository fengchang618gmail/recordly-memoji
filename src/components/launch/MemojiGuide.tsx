import { ArrowRightIcon, CheckIcon, MicrophoneIcon, SmileyIcon } from "@phosphor-icons/react";
import { type DOMAttributes, useState } from "react";
import { RxDragHandleDots2 } from "react-icons/rx";
import {
	clearMemojiPermissionRelaunchRequirement,
	getMemojiPermissionContinueAction,
	markMemojiPermissionRequiresRelaunch,
} from "@/lib/memojiPermissionRestart";
import styles from "./MemojiGuide.module.css";
import { getMemojiGuideStep, type MemojiPermissionState } from "./memojiGuideState";

const steps = ["开权限", "连 iPhone", "选录制画面", "开始录制"];

export function MemojiGuide({
	permission,
	memojiReady,
	memojiIssue,
	sourceSelected,
	sourceName,
	microphoneEnabled,
	onToggleMicrophone,
	onConnect,
	onChooseSource,
	onRecord,
	onCollapse,
	onRefreshPermissions,
	dragHandleProps,
}: {
	permission: MemojiPermissionState;
	memojiReady: boolean;
	memojiIssue?: string;
	sourceSelected: boolean;
	sourceName: string;
	microphoneEnabled: boolean;
	onToggleMicrophone: () => void;
	onConnect: () => void;
	onChooseSource: () => void;
	onRecord: () => void;
	onCollapse: () => void;
	onRefreshPermissions: () => void;
	dragHandleProps?: DOMAttributes<HTMLButtonElement>;
}) {
	const step = getMemojiGuideStep({ permission, memojiReady, sourceSelected });
	const [busy, setBusy] = useState(false);
	const [restarting, setRestarting] = useState(false);
	const [error, setError] = useState("");
	const restartRequired = permission.startsWith("restart-");
	const settingsPermission =
		permission === "screen" || permission === "restart-screen"
			? "screen"
			: permission === "accessibility" || permission === "restart-accessibility"
				? "accessibility"
				: null;
	const permissionName = settingsPermission === "screen" ? "屏幕录制" : "辅助功能";
	const permissionCopy = restartRequired
		? settingsPermission === "screen"
			? "开好「屏幕与系统音频录制」后，macOS 需要重新打开应用才能启用屏幕采集。点击「已开启，下一步」会先检查开关，再自动重新打开应用；不会重启电脑。"
			: "开好「辅助功能」后，点击「已开启，下一步」检查授权。授权已生效就会直接进入下一步，无需重启应用。"
		: permission === "screen"
			? "请允许「屏幕录制」，让应用看见电脑画面。"
			: permission === "accessibility"
				? "请允许「辅助功能」，才能记录鼠标点击并自动放大重点。"
				: permission === "error"
					? "暂时读不到权限状态，请重新检查。"
					: "正在检查录屏和鼠标点击权限…";
	const details = [
		permissionCopy,
		"用数据线连接并解锁 iPhone。在手机打开「信息」→ 任一对话 →「＋」→「拟我表情」，选择会跟着你动的头像并保持竖屏。无需发送消息。",
		"选择要讲解的电脑屏幕或应用窗口。iPhone 头像会单独叠在画面上。",
		"先确认圆形预览里是卡通头像，再点开始。录完点「停止并编辑」，最后在右上角导出 MP4。",
	];
	const labels = [
		restartRequired
			? "已开启，下一步"
			: permission === "screen"
				? "打开屏幕录制设置"
				: permission === "accessibility"
					? "打开辅助功能设置"
					: "重新检查权限",
		"检查 iPhone 连接",
		"选择电脑画面",
		"开始录制",
	];
	const openPermissionSettings = async () => {
		if (!settingsPermission) {
			onRefreshPermissions();
			return;
		}
		const result = await window.electronAPI.setupMemojiPermission(settingsPermission);
		if (result.cancelled) return;
		if (!result.success) throw new Error(result.error || "没能打开系统设置，请稍后重试。");
		if (result.openedSettings) markMemojiPermissionRequiresRelaunch(settingsPermission);
		onRefreshPermissions();
	};
	const continueAfterPermission = async () => {
		if (!settingsPermission) return;
		let action: ReturnType<typeof getMemojiPermissionContinueAction>;
		if (settingsPermission === "screen") {
			const status = await window.electronAPI.getScreenRecordingPermissionStatus();
			if (!status.success) throw new Error("暂时读不到屏幕录制权限，请点击下方按钮重试。");
			action = getMemojiPermissionContinueAction({
				permission: settingsPermission,
				screenStatus: status.status,
				accessibilityTrusted: false,
			});
		} else {
			const status = await window.electronAPI.getAccessibilityPermissionStatus();
			if (!status.success) throw new Error("暂时读不到辅助功能权限，请点击下方按钮重试。");
			action = getMemojiPermissionContinueAction({
				permission: settingsPermission,
				screenStatus: "unknown",
				accessibilityTrusted: status.trusted,
			});
		}
		if (action === "open-settings") {
			setError(
				"系统还没有确认「" +
					permissionName +
					"」已开启。请检查开关，再点下方按钮重新检查。",
			);
			return;
		}
		if (action === "continue") {
			clearMemojiPermissionRelaunchRequirement();
			onRefreshPermissions();
			return;
		}
		const result = await window.electronAPI.relaunchMemojiAfterPermissions();
		if (!result.success)
			throw new Error(result.error || "未能重新打开应用。请保存工作后再试。");
		clearMemojiPermissionRelaunchRequirement();
		setRestarting(true);
	};
	const act = async () => {
		if (busy || restarting) return;
		setError("");
		setBusy(true);
		try {
			if (step === 0) {
				if (restartRequired) await continueAfterPermission();
				else await openPermissionSettings();
			} else if (step === 1) onConnect();
			else if (step === 2) onChooseSource();
			else onRecord();
		} catch (cause) {
			setError(
				cause instanceof Error
					? cause.message
					: "操作未完成，请重试。也可按 ⌘Q 退出后重新打开「拟我录屏」。",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<section
			className={styles.card + " launch-theme pointer-events-auto"}
			data-hud-interactive
			aria-label="拟我录屏使用指引"
		>
			<header className={styles.header}>
				<div className={styles.heading}>
					<div className={styles.identity}>
						<SmileyIcon size={24} aria-hidden="true" />
						<div>
							<strong>拟我录屏</strong>
							<p>不露脸，也能把教程讲清楚。</p>
						</div>
					</div>
					<button
						type="button"
						className={styles.dragHandle}
						title="按住拖动引导；双击复位，也可用方向键移动"
						aria-label="拖动引导，双击复位，可用方向键移动"
						{...dragHandleProps}
					>
						<RxDragHandleDots2 size={20} aria-hidden="true" />
						拖动引导
					</button>
				</div>
				<button type="button" className={styles.quiet} onClick={onCollapse}>
					收起指引
				</button>
			</header>
			<ol className={styles.steps} aria-label="准备进度">
				{steps.map((label, index) => (
					<li
						key={label}
						data-current={step === index}
						data-complete={index < step}
						aria-current={step === index ? "step" : undefined}
					>
						<span className={styles.number}>
							{index < step ? <CheckIcon size={15} aria-label="已完成" /> : index + 1}
						</span>
						<span>{label}</span>
					</li>
				))}
			</ol>
			<div className={styles.detail}>
				<h2>
					{restartRequired
						? settingsPermission === "screen"
							? "确认屏幕录制权限，继续"
							: "确认辅助功能权限，继续"
						: `${step + 1}. ${steps[step]}`}
				</h2>
				<p role="status">{details[step]}</p>
				{step === 0 && settingsPermission && (
					<div className={styles.permissionHelp}>
						{restartRequired ? (
							<p>
								系统会先检查当前开关。未开启时不会循环打开设置；辅助功能已生效就直接继续，屏幕录制已生效则自动重新打开应用。
							</p>
						) : (
							<ol>
								<li>点击下方按钮，打开系统设置。</li>
								<li>找到「拟我录屏」，打开它旁边的开关。</li>
								<li>回到本应用，点击「已开启，下一步」继续。</li>
							</ol>
						)}
						{settingsPermission === "screen" && (
							<p>
								请选择「屏幕与系统音频录制」列表里的本应用；下方「仅系统录音」无需设置。
							</p>
						)}
					</div>
				)}
				{step === 1 && (
					<p className={styles.hint}>
						{memojiIssue ||
							"支持动态拟我表情的 Face ID iPhone；接入后会自动显示头像预览。"}
					</p>
				)}
				{step === 3 && (
					<>
						<p className={styles.source}>录制画面：{sourceName}</p>
						<label className={styles.mic}>
							<input
								type="checkbox"
								checked={microphoneEnabled}
								onChange={onToggleMicrophone}
							/>
							<MicrophoneIcon size={17} aria-hidden="true" />
							录我的声音 <span>可选</span>
						</label>
					</>
				)}
				{error && (
					<p id="memoji-guide-error" className={styles.error} role="alert">
						{error}
					</p>
				)}
				<button
					type="button"
					className={styles.primary}
					onClick={() => void act()}
					disabled={busy || restarting || permission === "checking"}
					aria-describedby={error ? "memoji-guide-error" : undefined}
				>
					{restarting ? "正在退出并重新打开…" : busy ? "请稍候…" : labels[step]}
					<ArrowRightIcon size={17} aria-hidden="true" />
				</button>
			</div>
			<footer>适合不想露脸的 i 人 · 基于 Recordly 1.4.0 · 无需注册</footer>
		</section>
	);
}
