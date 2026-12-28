import AVFoundation
import AppKit
import UserNotifications
import VisorKit

protocol PermissionSource {
  // oxlint-disable-next-line visor/comments -- status reads never prompt, except the backend's first local network probe
  /// Status reads never prompt, except the backend's Local Network check, whose first probe is what makes macOS ask.
  func states(of permissions: [Permission], client: VisorClient?) async throws -> [String: PermissionState]
  func ask(_ permission: Permission) async
  func guide(_ permission: Permission, reopens: Bool, closed: @escaping () -> Void)
  func endGuide()
  func bringVisorBack()
}

enum PermissionSources {
  static let current: any PermissionSource = LivePermissions()
}

private struct LivePermissions: PermissionSource {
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

  // oxlint-disable-next-line visor/comments -- macOS refuses NSApp.activate() while Settings is in front, but not a reopen
  /// Comes back only from System Settings, waiting up to 3 seconds for an approval sheet to close, so a grant never
  /// pulls Visor over another app someone switched to. macOS ignores `NSApp.activate()` here; reopening the app works.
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

  // oxlint-disable-next-line visor/comments -- macOS keeps answering an app with windows "no" until it reopens
  /// Only a yes is an answer: after a no, macOS keeps saying no to the app until it reopens. A backend on this Mac sees
  /// the switch live, so its answer replaces this one.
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
