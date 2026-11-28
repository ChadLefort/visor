import Foundation
import UserNotifications
import VisorKit

/// Opens each alert's sealed text with the key this phone's own Visor gave it, before iOS shows the
/// alert. APNs, the relay and the lock screen only ever see the placeholder. An alert this can't
/// open, or one that has expired, shows that it couldn't be read and carries nothing the app acts on.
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

    return shown
  }
}
