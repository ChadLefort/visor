import AppKit
import Foundation

enum ComposerScreenshot {
  private static var capturing = false

  static var canCapture: Bool {
    !capturing && KeyCatcherView.activeIntake() != nil
  }

  static func captureIntoFocused(app: AppModel, window: NSWindow? = nil) {
    guard let intake = KeyCatcherView.activeIntake(in: window) else { return }

    capture(into: intake, app: app)
  }

  static func capture(into intake: ComposerIntake, app: AppModel) {
    guard !capturing else { return }

    capturing = true

    let destination = FileManager.default.temporaryDirectory
      .appending(path: "visor-screenshot-\(UUID().uuidString).png")

    Task {
      defer {
        capturing = false
        try? FileManager.default.removeItem(at: destination)
      }

      let result = await runCapture(to: destination)

      switch result {
      case .captured:
        intake.takeFiles([destination])
      case .cancelled:
        break
      case .failed(let message):
        app.failure = message
      }
    }
  }

  private enum CaptureOutcome: Sendable {
    case captured
    case cancelled
    case failed(String)
  }

  private nonisolated static func runCapture(to destination: URL) async -> CaptureOutcome {
    await withCheckedContinuation { continuation in
      let process = Process()

      process.executableURL = URL(filePath: "/usr/sbin/screencapture")
      process.arguments = ["-i", destination.path]
      process.terminationHandler = { finished in
        if FileManager.default.fileExists(atPath: destination.path) {
          continuation.resume(returning: .captured)
        } else if finished.terminationStatus == 0 {
          continuation.resume(returning: .cancelled)
        } else {
          continuation.resume(
            returning: .failed(
              CGPreflightScreenCaptureAccess()
                ? "Couldn't capture a screenshot."
                : "Screenshots need Screen Recording. Turn it on for Visor in Settings, Permissions."))
        }
      }

      do {
        try process.run()
      } catch {
        continuation.resume(returning: .failed("Couldn't start screenshot capture: \(error.localizedDescription)"))
      }
    }
  }
}
