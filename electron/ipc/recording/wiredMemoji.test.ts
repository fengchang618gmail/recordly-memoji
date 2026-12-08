import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));
vi.mock("../paths/binaries", () => ({
	getNativeArchTag: () => "darwin-arm64",
	resolveUnpackedAppPath: (...segments: string[]) => "/" + segments.join("/"),
}));

import {
	getWiredMemojiSignal,
	isWiredMemojiWindow,
	isWiredMemojiWindowReady,
	prepareWiredMemojiPreview,
	stopWiredMemojiPreview,
} from "./wiredMemoji";

function mockChild() {
	const result = Object.assign(new EventEmitter(), {
		pid: 1234,
		stdout: new EventEmitter(),
		stderr: { resume: vi.fn() },
		kill: vi.fn(),
	});
	spawn.mockReturnValueOnce(result);
	return result;
}

afterEach(() => {
	stopWiredMemojiPreview();
	spawn.mockReset();
});

it("keeps the same preview window across recovery and only offers it while frames are flowing", async () => {
	const child = mockChild();
	const source = { processId: 1234, windowTitle: "iPhone 有线预览" };
	const opening = prepareWiredMemojiPreview();
	child.stdout.emit("data", Buffer.from("ready\n"));
	await expect(opening).resolves.toBe("ready");
	child.stdout.emit("data", Buffer.from("recovering\n"));
	expect(getWiredMemojiSignal(1234)).toBe("recovering");
	expect(isWiredMemojiWindow(source)).toBe(true);
	expect(isWiredMemojiWindowReady(source)).toBe(false);
	await expect(prepareWiredMemojiPreview()).resolves.toBe("recovering");
	child.stdout.emit("data", Buffer.from("ready\n"));
	expect(getWiredMemojiSignal(1234)).toBe("ready");
	expect(isWiredMemojiWindowReady(source)).toBe(true);
	expect(spawn).toHaveBeenCalledTimes(1);
});

it.each([
	"no-device",
	"multiple-devices",
] as const)("reports %s without holding the preview", async (status) => {
	const child = mockChild();
	const opening = prepareWiredMemojiPreview();
	child.stdout.emit("data", Buffer.from(status + "\n"));
	await expect(opening).resolves.toBe(status);
	expect(child.kill).toHaveBeenCalledOnce();
});

it("shares one preview and trusts only its own PID and window title", async () => {
	const child = mockChild();
	const started = prepareWiredMemojiPreview();
	expect(prepareWiredMemojiPreview()).toBe(started);
	child.stdout.emit("data", Buffer.from("re"));
	child.stdout.emit("data", Buffer.from("ady\n"));
	await expect(started).resolves.toBe("ready");
	await expect(prepareWiredMemojiPreview()).resolves.toBe("ready");
	expect(spawn).toHaveBeenCalledTimes(1);
	expect(isWiredMemojiWindow({ processId: 1234, windowTitle: "iPhone 有线预览" })).toBe(true);
	expect(isWiredMemojiWindow({ processId: 9999, windowTitle: "iPhone 有线预览" })).toBe(false);
	child.emit("exit");
	expect(isWiredMemojiWindow({ processId: 1234, windowTitle: "iPhone 有线预览" })).toBe(false);
});
