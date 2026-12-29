import AppKit
import QuickLookUI
import UserNotifications
import VisorKit

final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  private var app: AppModel { AppModel.shared }
  private var following: Task<Void, Never>?
  private var alerting: Task<Void, Never>?

  // oxlint-disable-next-line visor/comments -- UNUserNotificationCenter needs its delegate before launch finishes
  // Before launch finishes, so a notification that launched the app reaches it.
  func applicationWillFinishLaunching(_ notification: Notification) {
    // oxlint-disable-next-line visor/comments -- macOS shows a held letter's accents instead of repeating it, unless an app's defaults say no
    UserDefaults.standard.register(defaults: ["ApplePressAndHoldEnabled": false])

    let center = UNUserNotificationCenter.current()

    center.delegate = self
    center.setNotificationCategories(Notifications.categories)
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(woke), name: NSWorkspace.didWakeNotification, object: nil)
    DistributedNotificationCenter.default().addObserver(
      self, selector: #selector(schemeChanged), name: Notification.Name("AppleInterfaceThemeChangedNotification"),
      object: nil)
    following = Task { await followSignIn() }
    alerting = Task {
      for await _ in Observations({ AppModel.shared.homeClient.map(ObjectIdentifier.init) }) {
        await DeskAlerts.shared.follow(app)
      }
    }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.servicesProvider = SendToVisorService.shared
    DockIcon.start()
    MenuBarItem.shared.show(app)
    NotificationCenter.default.addObserver(
      self, selector: #selector(menuClosed), name: NSMenu.didEndTrackingNotification, object: nil)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI quits an app whose main scene is a Window once that window closes
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
    DockMenu.shared.build(app: app)
  }

  nonisolated override func acceptsPreviewPanelControl(_ panel: QLPreviewPanel!) -> Bool {
    true
  }

  nonisolated override func beginPreviewPanelControl(_ panel: QLPreviewPanel!) {
    MainActor.assumeIsolated {
      QuickLookPreview.shared.attach(to: panel)
    }
  }

  nonisolated override func endPreviewPanelControl(_ panel: QLPreviewPanel!) {
    MainActor.assumeIsolated {
      QuickLookPreview.shared.detach(from: panel)
    }
  }

  func applicationDidBecomeActive(_ notification: Notification) {
    Diagnostics.breadcrumb(.lifecycle, "foreground")
    app.presence.foreground()
    app.queries.paused = false
    app.queries.refetchStale()
    Task { await ErrorReporting.ask(app.homeClient) }
    Task { await DeskAlerts.shared.follow(app) }
  }

  func applicationDidResignActive(_ notification: Notification) {
    Diagnostics.breadcrumb(.lifecycle, "background")
    app.presence.background()
    app.queries.paused = true
  }

  // oxlint-disable-next-line visor/comments -- macOS keeps an app running through sleep
  // macOS keeps the app running while the Mac sleeps, so its streams wake stale.
  @objc private func woke() {
    Diagnostics.breadcrumb(.lifecycle, "wake")
    app.wake()
    Task { await DeskAlerts.shared.follow(app) }
  }

  @objc private func schemeChanged() { ThemeStore.shared.follow(light: SystemScheme.light) }

  // oxlint-disable-next-line visor/comments -- NSToolbar keeps its overflow menu's items after closing it
  // AppKit fills a toolbar's overflow menu each time it opens but looks through what is left in it for every shortcut,
  // and raises over an item whose button left with its page, so no ⌘ shortcut would run again.
  @objc private func menuClosed(_ note: Notification) {
    guard let menu = note.object as? NSMenu, menu.items.contains(where: { $0.representedObject is NSToolbarItem })
    else { return }

    // oxlint-disable-next-line visor/comments -- AppKit runs the chosen item's action after tracking ends
    // On the next pass, because AppKit still has to run the item just picked.
    Task { menu.removeAllItems() }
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

      if await setupFinished() { await Notifications.requestPermission() }
    }
  }

  private func setupFinished() async -> Bool {
    guard let client = app.homeClient, let settings = try? await SettingsService.snapshot.run(on: client) else {
      return false
    }

    return !SetupProgress.unfinished(settings)
  }
}
