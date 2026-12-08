#if DEBUG
  import Foundation
  import SwiftUI
  import UIKit
  import UserNotifications
  import VisorKit

  extension View {
    @ViewBuilder
    func demoReplyNotice() -> some View {
      if let key = UserDefaults.standard.string(forKey: "VisorNotifyDemo") {
        modifier(DemoReplyNotice(key: key))
      } else {
        self
      }
    }
  }

  private struct DemoReplyNotice: ViewModifier {
    let key: String
    @State private var pending: UNNotificationContent?

    func body(content: Content) -> some View {
      content
        .overlay(alignment: .topLeading) {
          if pending != nil {
            Text("ready").font(.system(size: 1)).opacity(0.01).accessibilityIdentifier("notify-ready")
          }
        }
        .task {
          guard (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert])) == true else {
            return
          }

          pending = notice(key)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
          guard let pending else { return }

          self.pending = nil
          UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: key, content: pending, trigger: nil), withCompletionHandler: nil)
        }
    }

    private func notice(_ key: String) -> UNNotificationContent? {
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
