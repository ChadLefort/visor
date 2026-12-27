import Foundation
import UserNotifications
import VisorKit

nonisolated final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(
    _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    contentHandler(Self.opened(request.content))
  }

  private static func opened(_ content: UNNotificationContent) -> UNNotificationContent {
    let shown = (content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()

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
