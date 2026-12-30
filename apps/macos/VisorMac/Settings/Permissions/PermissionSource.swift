import AVFoundation
import AppKit
import UserNotifications
import VisorKit

struct LivePermissions {
  // oxlint-disable-next-line visor/comments -- status reads never prompt, except the backend's Local Network check, whose first probe is what makes macOS ask
  func states(of permissions: [Permission], client: VisorClient?) async throws -> [String: PermissionState] {
    var states = [
      Permission.notifications: Self.state(await UNUserNotificationCenter.current().notificationSettings()),
      Permission.microphone: Self.state(AVCaptureDevice.authorizationStatus(for: .audio)),
      Permission.screenRecording: Self.screenRecording,
    ]

    if let client, permissions.contains(where: { states[$0.id] == nil }) {
      for check in try await client.setupPermissions() {
        states[check.permission] = check.granted.map { $0 ? .granted : .off } ?? .unknown
      }
    }

    return states
  }

  func ask(_ permission: Permission) async {
    switch permission.id {
    case Permission.notifications: await Notifications.requestPermission()
    case Permission.microphone: _ = await AVCaptureDevice.requestAccess(for: .audio)
    default: break
    }
  }

  func guide(_ permission: Permission, reopens: Bool, closed: @escaping () -> Void) {
    PermissionGuide.shared.show(permission, reopens: reopens, closed: closed)
  }

  func endGuide() { PermissionGuide.shared.close() }

  // oxlint-disable-next-line visor/comments -- macOS ignores NSApp.activate() while Settings is in front, but not a reopen; waits 3 s for an approval sheet and never covers another app
  func bringVisorBack() {
    Task {
      for _ in 0..<30 where !NSApp.isActive {
        if SystemSettings.frontmost {
          _ = try? await NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: .init())

          return
        }

        try? await Task.sleep(for: .milliseconds(100))
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- after a no, macOS keeps saying no to an app with windows until it reopens, so only a yes counts; a backend on this Mac sees the switch live
  private static var screenRecording: PermissionState { CGPreflightScreenCaptureAccess() ? .granted : .unknown }

  private static func state(_ settings: UNNotificationSettings) -> PermissionState {
    switch settings.authorizationStatus {
    case .authorized, .provisional, .ephemeral: .granted
    case .denied: .off
    case .notDetermined: .notAsked
    @unknown default: .unknown
    }
  }

  private static func state(_ status: AVAuthorizationStatus) -> PermissionState {
    switch status {
    case .authorized: .granted
    case .denied, .restricted: .off
    case .notDetermined: .notAsked
    @unknown default: .unknown
    }
  }
}
