import ActivityKit
import UIKit
import UserNotifications
import VisorKit

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let center = UNUserNotificationCenter.current()

    center.delegate = self
    center.setNotificationCategories(Notifications.categories)
    application.shortcutItems = QuickActions.items

    return true
  }

  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    if let item = options.shortcutItem { QuickActions.open(item) }

    let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)

    configuration.delegateClass = QuickActionScene.self

    return configuration
  }

  private var app: AppModel { AppModel.shared }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Notifications.register(deviceToken, on: app.homeClient)
  }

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
  static let rexAllow = NotificationButtons.server.actions.rexAllow
  static let rexDeny = NotificationButtons.server.actions.rexDeny
  static let rexOption1 = NotificationButtons.server.actions.rexOption1
  static let rexOption2 = NotificationButtons.server.actions.rexOption2
  static let rexOption3 = NotificationButtons.server.actions.rexOption3
  static let rexReply = NotificationButtons.server.actions.rexReply

  /// The categories the server sends, each with its buttons. Approve, Stop and Rex actions unlock
  /// the phone first; Reply takes text right on the notification.
  static var categories: Set<UNNotificationCategory> {
    let actions: [String: UNNotificationAction] = [
      "approve": UNNotificationAction(identifier: approve, title: "Approve", options: [.authenticationRequired]),
      "reply": UNTextInputNotificationAction(
        identifier: reply, title: "Reply", options: [], textInputButtonTitle: "Send",
        textInputPlaceholder: "Reply to Visor"),
      "stop": UNNotificationAction(identifier: stop, title: "Stop", options: [.authenticationRequired, .destructive]),
      "rexAllow": UNNotificationAction(identifier: rexAllow, title: "Allow", options: [.authenticationRequired]),
      "rexDeny": UNNotificationAction(
        identifier: rexDeny, title: "Deny", options: [.authenticationRequired, .destructive]),
      "rexOption1": UNNotificationAction(identifier: rexOption1, title: "Option 1", options: [.authenticationRequired]),
      "rexOption2": UNNotificationAction(identifier: rexOption2, title: "Option 2", options: [.authenticationRequired]),
      "rexOption3": UNNotificationAction(identifier: rexOption3, title: "Option 3", options: [.authenticationRequired]),
      "rexReply": UNTextInputNotificationAction(
        identifier: rexReply, title: "Reply", options: [.authenticationRequired], textInputButtonTitle: "Send",
        textInputPlaceholder: "Answer"),
    ]

    return Set(
      NotificationButtons.server.categories.map { id, buttons in
        UNNotificationCategory(identifier: id, actions: buttons.compactMap { actions[$0] }, intentIdentifiers: [])
      })
  }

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

  /// Reads the actual aps-environment from the embedded provisioning profile so Release builds
  /// signed with a Development profile (such as local devicectl installs) still report sandbox.
  static var environment: String {
    if let profile = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let data = try? Data(contentsOf: profile),
      let text = String(data: data, encoding: .isoLatin1),
      let start = text.range(of: "<plist"),
      let end = text.range(of: "</plist>"),
      let plistData = String(text[start.lowerBound..<end.upperBound]).data(using: .utf8),
      let plist = try? PropertyListSerialization.propertyList(from: plistData, format: nil) as? [String: Any],
      let entitlements = plist["Entitlements"] as? [String: Any],
      let aps = entitlements["aps-environment"] as? String
    {
      return aps == "development" ? "development" : "production"
    }

    #if DEBUG
      return "development"
    #else
      return "production"
    #endif
  }

  static func handle(_ response: UNNotificationResponse, app: AppModel) async {
    let info = response.notification.request.content.userInfo
    let key = info["key"] as? String

    if let rexAction = rexAction(for: response) {
      await respondRex(rexAction, info: info, app: app)

      return
    }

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
      } else if let path = info["path"] as? String, let deepLink = DeepLink.fromPath(path) {
        app.openFound(deepLink)
      } else if let link = (info["url"] as? String).flatMap(URL.init(string:)), link.scheme == "https" {
        // A notice another linked instance relayed opens its screen here when it's in the group,
        // and that instance's page in the browser otherwise.
        if !(await app.openRelayed(link)) { await UIApplication.shared.open(link) }
      }
    }
  }

  private static func rexAction(for response: UNNotificationResponse) -> RexRespondAction? {
    switch response.actionIdentifier {
    case rexAllow: return .allow
    case rexDeny: return .deny
    case rexOption1: return .option(0)
    case rexOption2: return .option(1)
    case rexOption3: return .option(2)
    case rexReply:
      guard
        let text = (response as? UNTextInputNotificationResponse)?.userText
          .trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty
      else { return nil }

      return .reply(text)
    default: return nil
    }
  }

  private static func respondRex(_ action: RexRespondAction, info: [AnyHashable: Any], app: AppModel) async {
    do {
      guard let target = try await rexTarget(from: info, app: app) else { return }

      _ = try await RexConnection.respond(
        target.client, session: target.session, block: target.block, action: action)
    } catch {
      app.failure = "Couldn't respond to terminal: \(error.localizedDescription)"
    }
  }

  private static func rexTarget(
    from info: [AnyHashable: Any], app: AppModel
  ) async throws -> (client: VisorClient, session: String, block: String)? {
    if let path = info["path"] as? String, case .rex(let session, let block) = DeepLink.fromPath(path) {
      return (try app.ownClient(), session, block)
    }

    if let link = (info["url"] as? String).flatMap(URL.init(string:)), link.scheme == "https" {
      let parts = link.pathComponents.filter { $0 != "/" }

      if parts.count == 3, parts[0] == "rex", let instance = await app.relayedMember(for: link) {
        return (try await app.linkedClient(instance), parts[1], parts[2])
      }
    }

    return nil
  }

  // The notice came from this phone's own Visor, so its actions go there even while another is shown.
  private static func act(_ what: String, _ app: AppModel, _ action: (VisorClient) async throws -> Void) async {
    do {
      try await action(app.ownClient())
    } catch {
      app.failure = "\(what): \(error.localizedDescription)"
    }
  }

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

  /// Hands the server the token that starts the phone's Live Activity and the token that updates it,
  /// as each changes. Signing in again keeps the watch already running.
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

enum Presence {
  static let page = "ios-" + UUID().uuidString.lowercased().prefix(18)

  static func show(_ key: String?, on client: VisorClient?) {
    Notifications.tell(client) { try await $0.present(key, page: page) }
  }

  static func report(_ key: String, on client: VisorClient?) async -> Duration? {
    try? await client?.present(key, page: page)
  }
}
