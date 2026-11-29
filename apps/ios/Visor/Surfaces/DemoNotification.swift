#if DEBUG
  import Foundation
  import UIKit
  import UserNotifications
  import VisorKit

  extension DemoMode {
    /// The chat whose reply notice arrives once the app is in the background, as the notification
    /// service passes one on after opening it, for tapping as the owner would: `-VisorNotifyDemo TEST-428`.
    static var replyNotice: String? { UserDefaults.standard.string(forKey: "VisorNotifyDemo") }

    static func sendReplyNotice(_ key: String) {
      Task {
        let center = UNUserNotificationCenter.current()

        guard (try? await center.requestAuthorization(options: [.alert])) == true, let content = notice(key) else {
          return
        }

        for await _ in NotificationCenter.default.notifications(named: UIApplication.didEnterBackgroundNotification) {
          try? await center.add(UNNotificationRequest(identifier: key, content: content, trigger: nil))

          return
        }
      }
    }

    private static func notice(_ key: String) -> UNNotificationContent? {
      let exp = Int(Date.now.timeIntervalSince1970) + 3600
      let json = #"{"title":"Visor","body":"\#(key) replied","exp":\#(exp),"key":"\#(key)"}"#

      guard let alert = try? JSONDecoder().decode(PushAlert.self, from: Data(json.utf8)) else { return nil }

      let content = UNMutableNotificationContent()

      content.title = alert.title
      content.body = alert.body
      content.userInfo = alert.userInfo

      return content
    }
  }
#endif
