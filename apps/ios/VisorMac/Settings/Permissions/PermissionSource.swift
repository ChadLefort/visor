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
  static let current: any PermissionSource = {
    #if DEBUG
      if let fixture = FixturePermissions.launched { return fixture }
    #endif

    return LivePermissions()
  }()
}

private struct LivePermissions: PermissionSource {
  func states(of permissions: [Permission], client: VisorClient?) async throws -> [String: PermissionState] {
    var states = [
      Permission.notifications: Self.state(await UNUserNotificationCenter.current().notificationSettings()),
      Permission.microphone: Self.state(AVCaptureDevice.authorizationStatus(for: .audio)),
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

  // oxlint-disable-next-line visor/comments -- macOS 14 activation is cooperative; Settings may hold the front behind a sheet
  /// Comes back only from System Settings, waiting up to 3 seconds for an approval sheet to close, so a grant never
  /// pulls Visor over another app someone switched to.
  func bringVisorBack() {
    Task {
      for _ in 0..<30 where !NSApp.isActive {
        if SystemSettings.frontmost {
          NSApp.activate()
          NSApp.windows.first { $0.isVisible && $0.canBecomeMain }?.makeKeyAndOrderFront(nil)

          return
        }

        try? await Task.sleep(for: .milliseconds(100))
      }
    }
  }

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
