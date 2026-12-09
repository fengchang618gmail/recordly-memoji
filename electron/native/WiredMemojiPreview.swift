import AppKit
import AVFoundation
import CoreMediaIO

func response(_ status: String) {
	FileHandle.standardOutput.write(Data("\(status)\n".utf8))
}

if CommandLine.arguments.dropFirst() == ["--version"] {
	response("recordly-wired-memoji 1")
	exit(0)
}

func muxedDevices() -> [AVCaptureDevice] {
	AVCaptureDevice.DiscoverySession(
		deviceTypes: [.external], mediaType: .muxed, position: .unspecified
	).devices
}

let baseline = Set(muxedDevices().map(\.uniqueID))
var property = CMIOObjectPropertyAddress(
	mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyAllowScreenCaptureDevices),
	mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
	mElement: CMIOObjectPropertyElement(kCMIOObjectPropertyElementMain)
)
var enabled: UInt32 = 1
guard CMIOObjectSetPropertyData(
	CMIOObjectID(kCMIOObjectSystemObject), &property, 0, nil,
	UInt32(MemoryLayout<UInt32>.size), &enabled
) == noErr else {
	response("device-unavailable")
	exit(1)
}

RunLoop.current.run(until: Date().addingTimeInterval(1.5))
let wiredDevices = muxedDevices().filter { !baseline.contains($0.uniqueID) }
guard wiredDevices.count == 1 else {
	response(wiredDevices.isEmpty ? "no-device" : "multiple-devices")
	exit(0)
}

final class PreviewFrames: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
	let layer = AVSampleBufferDisplayLayer()
	let queue = DispatchQueue(label: "recordly.wired-screen.frames")
	private var lastSampleAt: TimeInterval = 0
	private var lastEnqueuedAt: TimeInterval = 0
	private var enqueuedSinceReset = 0

	func activityTimes() -> (sample: TimeInterval, enqueued: TimeInterval) {
		queue.sync { (lastSampleAt, lastEnqueuedAt) }
	}

	func resetDisplay() {
		queue.sync {
			enqueuedSinceReset = 0
			response("recovering")
			if #available(macOS 15.0, *) {
				layer.sampleBufferRenderer.flush(removingDisplayedImage: true, completionHandler: nil)
			} else {
				layer.flushAndRemoveImage()
			}
		}
	}

	func captureOutput(
		_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection
	) {
		lastSampleAt = ProcessInfo.processInfo.systemUptime
		let renderer = layer.sampleBufferRenderer
		guard renderer.isReadyForMoreMediaData else { return }
		if let entries = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: true),
			CFArrayGetCount(entries) > 0,
			let entry = CFArrayGetValueAtIndex(entries, 0)
		{
			let metadata = Unmanaged<CFMutableDictionary>.fromOpaque(entry).takeUnretainedValue()
			CFDictionarySetValue(
				metadata,
				Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
				Unmanaged.passUnretained(kCFBooleanTrue).toOpaque()
			)
		}
		renderer.enqueue(sampleBuffer)
		lastEnqueuedAt = lastSampleAt
		if enqueuedSinceReset < 2 {
			enqueuedSinceReset += 1
			if enqueuedSinceReset == 2 { response("ready") }
		}
	}
}

guard let input = try? AVCaptureDeviceInput(device: wiredDevices[0]) else {
	response("device-unavailable")
	exit(1)
}

let session = AVCaptureSession()
let output = AVCaptureVideoDataOutput()
let frames = PreviewFrames()
guard session.canAddInput(input) else {
	response("device-unavailable")
	exit(1)
}
session.addInput(input)
guard session.canAddOutput(output) else {
	response("device-unavailable")
	exit(1)
}
output.alwaysDiscardsLateVideoFrames = true
output.setSampleBufferDelegate(frames, queue: frames.queue)
session.addOutput(output)

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let screen = NSScreen.main else {
	response("device-unavailable")
	exit(1)
}
let visible = screen.visibleFrame
let height = min(640, visible.height * 0.72)
let width = height * 0.46
let window = NSWindow(
	contentRect: NSRect(
		x: visible.maxX - 1,
		y: visible.minY - height + 1,
		width: width,
		height: height
	),
	styleMask: .borderless,
	backing: .buffered,
	defer: false
)
window.title = "iPhone 有线预览"
window.backgroundColor = .black
window.ignoresMouseEvents = true
window.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
// Keep the capture surface almost entirely off-screen. ScreenCaptureKit can
// still capture a partially off-screen window at its full content size, while
// Recordly shows the cropped circular Memoji preview in its HUD.
window.level = .normal
window.contentView?.wantsLayer = true
window.contentView?.layer = frames.layer
frames.layer.videoGravity = .resizeAspect
window.orderBack(nil)

let parent = getppid()
let activity = ProcessInfo.processInfo.beginActivity(
	options: .userInitiatedAllowingIdleSystemSleep, reason: "Show the wired iPhone screen"
)
session.startRunning()
var lastRecoveryAt = ProcessInfo.processInfo.systemUptime
var nextRecoveryAt = lastRecoveryAt + 4
while getppid() == parent && wiredDevices[0].isConnected {
	RunLoop.current.run(until: Date().addingTimeInterval(1))
	let now = ProcessInfo.processInfo.systemUptime
	let activityTimes = frames.activityTimes()
	guard now >= nextRecoveryAt, now - max(lastRecoveryAt, activityTimes.enqueued) >= 4 else { continue }

	frames.resetDisplay()
	if !session.isRunning || now - max(lastRecoveryAt, activityTimes.sample) >= 4 {
		if session.isRunning { session.stopRunning() }
		session.startRunning()
	}
	lastRecoveryAt = ProcessInfo.processInfo.systemUptime
	nextRecoveryAt = lastRecoveryAt + 8
}
session.stopRunning()
ProcessInfo.processInfo.endActivity(activity)
