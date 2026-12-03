import Foundation
import UserNotifications
import VisorKit

/// Decrypts each push alert with the phone's push key before iOS displays it, so APNs and the relay
/// only ever see the placeholder. Unreadable or expired alerts are cleared of action metadata.
nonisolated final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(
    _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    contentHandler(Self.opened(request.content))
  }

  private static func opened(_ content: UNNotificationContent) -> UNNotificationContent {
    let shown = (content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()

    // The app group names the Keychain group the app keeps the key in, as `AppGroup` reads it.
    let group = Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String

    guard
      let pushKey = group.map(SharedPushKey.init(group:))?.load(),
      let alert = try? PushEnvelope.open(content.userInfo, pushKey: pushKey)
    else {
      (shown.title, shown.body) = PushEnvelope.unreadable
      shown.categoryIdentifier = ""
      shown.userInfo = [:]

      return shown
    }

    shown.title = alert.title
    shown.body = alert.body
    shown.categoryIdentifier = alert.category ?? ""
    shown.threadIdentifier = alert.threadId ?? ""
    shown.userInfo = alert.userInfo

    if let badge = alert.badge { shown.badge = NSNumber(value: badge) }

    return shown
  }
}
