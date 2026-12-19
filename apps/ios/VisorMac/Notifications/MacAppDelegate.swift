import AppKit
import UserNotifications
import VisorKit

final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  private var app: AppModel { AppModel.shared }
  private var following: Task<Void, Never>?

  // oxlint-disable-next-line visor/comments -- UNUserNotificationCenter needs its delegate before launch finishes
  // Before launch finishes, so a notification that launched the app reaches it.
  func applicationWillFinishLaunching(_ notification: Notification) {
    let center = UNUserNotificationCenter.current()

    center.delegate = self
    center.setNotificationCategories(Notifications.categories)
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(woke), name: NSWorkspace.didWakeNotification, object: nil)
    following = Task { await followSignIn() }
  }

  func applicationDidBecomeActive(_ notification: Notification) {
    app.presence.foreground()
    Task { await ErrorReporting.ask(app.homeClient) }
  }

  func applicationDidResignActive(_ notification: Notification) {
    app.presence.background()
  }

  // oxlint-disable-next-line visor/comments -- macOS keeps an app running through sleep
  // macOS keeps the app running while the Mac sleeps, so its streams wake stale.
  @objc private func woke() {
    app.wake()
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    Notifications.presenting(notification, app: app)
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    await Notifications.handle(response, app: app)
  }

  private func followSignIn() async {
    var asked: URL?

    for await origin in Observations({ AppModel.shared.homeClient?.server.origin }) {
      guard origin != asked else { continue }

      asked = origin

      guard origin != nil else { continue }

      #if DEBUG
        if DemoMode.server != nil { continue }
      #endif

      await ErrorReporting.ask(app.homeClient)
      await Notifications.requestPermission()
    }
  }
}
