# Memoji capture design

```mermaid
flowchart LR
  iPhone[iPhone displays Memoji] --> WiredPreview[Native USB mirror preview]
  WiredPreview --> WindowCapture[Electron capture of the selected window]
  WindowCapture --> WebcamSidecar[Recordly webcam sidecar]
  MacScreen[Mac screen] --> MainRecording[ScreenCaptureKit recording]
  MacMic[Mac microphone] --> MainRecording
  WebcamSidecar --> Editor[Recordly crop and overlay editor]
  MainRecording --> Editor
```

The native helper enables wired screen discovery through CoreMediaIO, accepts one device, and renders the AVFoundation sample buffers in its own preview window. The Electron main process only trusts this window when its owner matches the spawned helper. For QuickTime fallback, ScreenCaptureKit supplies the window owner and Electron supplies the capture ID. Electron must deliver a decoded video frame with picture content before the source can be activated.

At recording start, the renderer verifies the same window and prepares the existing webcam MediaRecorder. The native recording excludes the mirror owner's process and the floating Recordly controls from the main picture. The screen recording and webcam file use Recordly's existing timing and project logic. Closing the recording HUD or quitting the app stops the helper.

The local Apple Silicon test app is named 拟我录屏 and uses the bundle ID `dev.recordly.memoji.auto` defined in `electron-builder.memoji.json5`. It stores data in `~/Library/Application Support/Recordly-memoji-1.4-prototype`. Auto-updates are disabled in the test build.
