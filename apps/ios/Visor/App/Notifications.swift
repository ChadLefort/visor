import ActivityKit
import UIKit
import UserNotifications
import VisorKit

/// Push notifications: the categories with their actions, the device token for the server, and
/// what a tap or an action does.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let center = UNUserNotificationCenter.current()

    center.delegate = self
    center.setNotificationCategories(Notifications.categories)

    return true
  }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Notifications.register(deviceToken)
  }

  // A notice about something else shows even while the app is open.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    [.banner, .list, .sound]
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    await Notifications.handle(response)
  }
}

enum Notifications {
  static let approve = "VISOR_APPROVE"
  static let reply = "VISOR_REPLY"
  static let stop = "VISOR_STOP"

  /// Approve and Stop unlock the phone first; Reply takes text right on the notification.
  static var categories: Set<UNNotificationCategory> {
    let approveAction = UNNotificationAction(identifier: approve, title: "Approve", options: [.authenticationRequired])
    let replyAction = UNTextInputNotificationAction(
      identifier: reply, title: "Reply", options: [], textInputButtonTitle: "Send",
      textInputPlaceholder: "Reply to Visor")
    let stopAction = UNNotificationAction(
      identifier: stop, title: "Stop", options: [.authenticationRequired, .destructive])

    return [
      UNNotificationCategory(
        identifier: "VISOR_APPROVAL", actions: [approveAction, replyAction, stopAction], intentIdentifiers: []),
      UNNotificationCategory(identifier: "VISOR_QUESTION", actions: [replyAction], intentIdentifiers: []),
      UNNotificationCategory(identifier: "VISOR_BLOCKED", actions: [replyAction, stopAction], intentIdentifiers: []),
      UNNotificationCategory(identifier: "VISOR_FINISHED", actions: [replyAction], intentIdentifiers: []),
    ]
  }

  /// Asks once, after sign-in, then registers with APNs.
  static func requestPermission() async {
    let granted =
      (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])) ?? false

    if granted { UIApplication.shared.registerForRemoteNotifications() }
  }

  /// This phone's APNs device token, kept across launches, which Live Activity tokens are sent with
  /// so unregistering the phone forgets them too.
  private static var device = UserDefaults.standard.string(forKey: AppPreferences.pushDevice)
  private static var waitingForDevice: [CheckedContinuation<String, Never>] = []
  private static var watching = false

  static func register(_ token: Data) {
    let hex = hex(token)

    device = hex
    UserDefaults.standard.set(hex, forKey: AppPreferences.pushDevice)
    for waiting in waitingForDevice { waiting.resume(returning: hex) }
    waitingForDevice = []

    tell("/api/push/apns/register", ["token": hex, "environment": environment])
  }

  /// Sends what the app reports on its own to this phone's own Visor, whichever one is shown. It stays
  /// quiet on failure: an older server may not take it, and the owner can't act on it.
  static func tell(_ path: String, _ body: some Encodable & Sendable) {
    guard let client = AppModel.shared.homeClient else { return }

    Task { try? await client.send(path, body) }
  }

  static var environment: String {
    #if DEBUG
      "development"
    #else
      "production"
    #endif
  }

  static func handle(_ response: UNNotificationResponse) async {
    let info = response.notification.request.content.userInfo
    let key = info["key"] as? String
    let app = AppModel.shared

    switch response.actionIdentifier {
    case approve:
      if let key { await act("Couldn't approve") { try await app.approve(key, on: $0) } }
    case stop:
      if let key { await act("Couldn't stop") { try await $0.send(AppModel.path(key, "stop")) } }
    case reply:
      if let key, let text = (response as? UNTextInputNotificationResponse)?.userText, !text.isEmpty {
        let body = OutgoingMessage(content: text, images: nil, requestId: UUID().uuidString)

        await act("Couldn't reply") { try await $0.send(AppModel.path(key, "messages"), body) }
      }
    default:
      if let key {
        app.openFound(.chat(key))
      } else if let link = (info["url"] as? String).flatMap(URL.init(string:)), link.scheme == "https" {
        // A notice another linked instance relayed opens its conversation here when it's in the group,
        // and that instance's page in the browser otherwise.
        if !app.openRelayed(link) { await UIApplication.shared.open(link) }
      }
    }
  }

  // The notice came from this phone's own Visor, so its actions go there even while another is shown.
  private static func act(_ what: String, _ action: (VisorClient) async throws -> Void) async {
    do {
      try await action(AppModel.shared.ownClient())
    } catch {
      AppModel.shared.failure = "\(what): \(error.localizedDescription)"
    }
  }

  // The device token, once APNs has handed it over; a fresh install waits for it.
  private static func deviceToken() async -> String {
    if let device { return device }

    return await withCheckedContinuation { waitingForDevice.append($0) }
  }

  private static func hex(_ token: Data) -> String { token.map { String(format: "%02x", $0) }.joined() }

  /// Hands the server the update token of the phone's one Live Activity, which it keeps one of per
  /// phone, the latest.
  static func tellActivity(_ token: Data) async {
    let device = await deviceToken()

    tell("/api/push/apns/activity", ["token": hex(token), "device": device, "environment": environment])
  }

  /// Hands the server the update token of the phone's one Live Activity, and the token that lets it
  /// start one, each with this phone's device token. Signing in again keeps the watch already running.
  static func watchActivityTokens() {
    guard !watching else { return }

    watching = true

    Task {
      for await token in Activity<VisorActivityAttributes>.pushToStartTokenUpdates {
        let hex = hex(token)
        let device = await deviceToken()

        tell("/api/push/apns/activity-start", ["token": hex, "device": device, "environment": environment])
      }
    }

    Task {
      for await activity in Activity<VisorActivityAttributes>.activityUpdates {
        Task {
          for await token in activity.pushTokenUpdates { await tellActivity(token) }
        }
      }
    }
  }
}

/// Tells the server which conversation is on screen, so it doesn't notify about it, as the web
/// app does.
enum Presence {
  private struct Answer: Decodable {
    let everyMs: Int
  }

  static let page = "ios-" + UUID().uuidString.lowercased().prefix(18)

  static func show(_ key: String?) { Notifications.tell("/api/push/presence", body(key)) }

  /// Says what's on screen and how long until it should say so again, which the server decides;
  /// nil when it couldn't be told.
  static func report(_ key: String) async -> Duration? {
    let answer = try? await AppModel.shared.homeClient?.post("/api/push/presence", body(key), as: Answer.self)

    return answer.map { .milliseconds($0.everyMs) }
  }

  private static func body(_ key: String?) -> [String: JSONValue] {
    var body: [String: JSONValue] = ["page": .string(String(page)), "desktopFocused": .bool(false)]

    if let key { body["conversation"] = .string(key) }

    return body
  }
}
