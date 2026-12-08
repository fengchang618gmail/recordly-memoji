const { execFileSync } = require("node:child_process");
const {
	chmodSync,
	copyFileSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} = require("node:fs");
const path = require("node:path");

module.exports = function prepareMemojiBinaries({ appOutDir, packager }) {
	const resources = path.join(
		appOutDir,
		`${packager.appInfo.productFilename}.app`,
		"Contents",
		"Resources",
	);
	const ffmpeg = path.join(resources, "app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg");
	execFileSync(ffmpeg, ["-version"], { stdio: "ignore" });
	const usbPreview = path.join(
		resources,
		"app.asar.unpacked/electron/native/bin/darwin-arm64/recordly-wired-memoji",
	);
	execFileSync(usbPreview, ["--version"], { stdio: "ignore" });

	const localFfprobe = execFileSync("/usr/bin/which", ["ffprobe"], { encoding: "utf8" }).trim();
	const ffprobe = path.join(resources, "bin", "ffprobe");
	mkdirSync(path.dirname(ffprobe), { recursive: true });
	copyFileSync(localFfprobe, ffprobe);
	chmodSync(ffprobe, 0o755);
	execFileSync(ffprobe, ["-version"], { stdio: "ignore" });

	// This build targets Apple Silicon only. Keep only runtime helpers for its
	// shipped features and drop debug maps and unused installer payloads.
	const unpacked = path.join(resources, "app.asar.unpacked");
	const nativeBins = path.join(unpacked, "electron/native/bin");
	for (const entry of readdirSync(nativeBins, { withFileTypes: true })) {
		if (entry.isDirectory() && entry.name !== "darwin-arm64") {
			rmSync(path.join(nativeBins, entry.name), { recursive: true, force: true });
		}
	}
	const whisper = path.join(nativeBins, "darwin-arm64");
	const whisperCli = path.join(whisper, "whisper-cli");
	execFileSync("/usr/bin/strip", ["-S", whisperCli]);
	execFileSync(whisperCli, ["--help"], { stdio: "ignore" });
	const whisperBytes = readFileSync(whisperCli);
	const whisperLatin1 = whisperBytes.toString("latin1");
	const buildRoots = [
		...new Set(
			whisperLatin1.match(
				/\/Users\/[^/\0]+\/(?:[^/\0]+\/)*?\.tmp\/whisper-runtime\/src-v1\.8\.4\/whisper\.cpp-1\.8\.4/g,
			) ?? [],
		),
	];
	for (const buildRoot of buildRoots) {
		const original = Buffer.from(buildRoot, "latin1");
		const replacement = Buffer.from("/usr/src/whisper.cpp", "latin1");
		let offset = whisperBytes.indexOf(original);
		while (offset !== -1) {
			whisperBytes.fill(0, offset, offset + original.length);
			replacement.copy(whisperBytes, offset);
			offset = whisperBytes.indexOf(original, offset + original.length);
		}
	}
	if (buildRoots.length > 0) writeFileSync(whisperCli, whisperBytes);
	for (const name of readdirSync(whisper)) {
		if (/^(?:whisper-bench|whisper-quantize|whisper-server|whisper-vad)/.test(name)) {
			rmSync(path.join(whisper, name), { recursive: true, force: true });
		}
	}
	const unusedFiles = [
		path.join(unpacked, "node_modules/uiohook-napi"),
		path.join(unpacked, "node_modules/capturekit"),
		path.join(unpacked, "node_modules/ffmpeg-static/install.js"),
		path.join(unpacked, "node_modules/ffmpeg-static/example.js"),
		path.join(unpacked, "node_modules/ffmpeg-static/ffmpeg.README"),
	];
	for (const file of unusedFiles) rmSync(file, { recursive: true, force: true });
	copyFileSync(path.join(process.cwd(), "LICENSE.md"), path.join(resources, "LICENSE.md"));
	const removeMaps = (directory) => {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const file = path.join(directory, entry.name);
			if (entry.isDirectory()) removeMaps(file);
			else if (entry.name.endsWith(".map")) rmSync(file, { force: true });
		}
	};
	if (statSync(unpacked).isDirectory()) removeMaps(unpacked);
};
