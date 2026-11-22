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

  // The system calls in here, outside SwiftUI, so this is where the app's model is reached.
  private var app: AppModel { AppModel.shared }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Notifications.register(deviceToken, on: app.homeClient)
  }

  // A notice about something else shows even while the app is open.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    [.banner, .list, .sound]
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    await Notifications.handle(response, app: app)
  }
}

enum Notifications {
  static let approve = NotificationButtons.server.actions.approve
  static let reply = NotificationButtons.server.actions.reply
  static let stop = NotificationButtons.server.actions.stop

  /// The categories the server sends, each with its buttons. Approve and Stop unlock the phone first;
  /// Reply takes text right on the notification.
  static var categories: Set<UNNotificationCategory> {
    let actions: [String: UNNotificationAction] = [
      "approve": UNNotificationAction(identifier: approve, title: "Approve", options: [.authenticationRequired]),
      "reply": UNTextInputNotificationAction(
        identifier: reply, title: "Reply", options: [], textInputButtonTitle: "Send",
        textInputPlaceholder: "Reply to Visor"),
      "stop": UNNotificationAction(identifier: stop, title: "Stop", options: [.authenticationRequired, .destructive]),
    ]

    return Set(
      NotificationButtons.server.categories.map { id, buttons in
        UNNotificationCategory(identifier: id, actions: buttons.compactMap { actions[$0] }, intentIdentifiers: [])
      })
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

  static func register(_ token: Data, on client: VisorClient?) {
    let hex = hex(token)

    device = hex
    UserDefaults.standard.set(hex, forKey: AppPreferences.pushDevice)
    for waiting in waitingForDevice { waiting.resume(returning: hex) }
    waitingForDevice = []

    tell(client) { try await $0.registerPush(hex, environment: environment) }
  }

  /// Sends what the app reports on its own to this phone's own Visor, whichever one is shown. It stays
  /// quiet on failure: an older server may not take it, and the owner can't act on it.
  static func tell(_ client: VisorClient?, _ report: @escaping (VisorClient) async throws -> Void) {
    guard let client else { return }

    Task { try? await report(client) }
  }

  static var environment: String {
    #if DEBUG
      "development"
    #else
      "production"
    #endif
  }

  static func handle(_ response: UNNotificationResponse, app: AppModel) async {
    let info = response.notification.request.content.userInfo
    let key = info["key"] as? String

    switch response.actionIdentifier {
    case approve:
      if let key { await act("Couldn't approve", app) { try await app.approve(key, on: $0) } }
    case stop:
      if let key { await act("Couldn't stop", app) { try await $0.stop(key) } }
    case reply:
      if let key, let text = (response as? UNTextInputNotificationResponse)?.userText, !text.isEmpty {
        await act("Couldn't reply", app) { try await $0.sendMessage(text, to: key) }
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
  private static func act(_ what: String, _ app: AppModel, _ action: (VisorClient) async throws -> Void) async {
    do {
      try await action(app.ownClient())
    } catch {
      app.failure = "\(what): \(error.localizedDescription)"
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
  static func tellActivity(_ token: Data, on client: VisorClient?) async {
    let device = await deviceToken()

    tell(client) { try await $0.registerActivity(hex(token), device: device, environment: environment) }
  }

  /// Hands the server the update token of the phone's one Live Activity, and the token that lets it
  /// start one, each with this phone's device token. Signing in again keeps the watch already running.
  static func watchActivityTokens(_ app: AppModel) {
    guard !watching else { return }

    watching = true

    Task {
      for await token in Activity<VisorActivityAttributes>.pushToStartTokenUpdates {
        let hex = hex(token)
        let device = await deviceToken()

        tell(app.homeClient) { try await $0.registerActivityStart(hex, device: device, environment: environment) }
      }
    }

    Task {
      for await activity in Activity<VisorActivityAttributes>.activityUpdates {
        Task {
          for await token in activity.pushTokenUpdates { await tellActivity(token, on: app.homeClient) }
        }
      }
    }
  }
}

/// Tells the server which conversation is on screen, so it doesn't notify about it, as the web
/// app does.
enum Presence {
  static let page = "ios-" + UUID().uuidString.lowercased().prefix(18)

  static func show(_ key: String?, on client: VisorClient?) {
    Notifications.tell(client) { try await $0.present(key, page: page) }
  }

  /// Says what's on screen and how long until it should say so again, which the server decides;
  /// nil when it couldn't be told.
  static func report(_ key: String, on client: VisorClient?) async -> Duration? {
    try? await client?.present(key, page: page)
  }
}
