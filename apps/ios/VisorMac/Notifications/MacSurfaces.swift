import AppKit
import VisorKit

enum Surfaces: AppSurfaces {
  static func arrived(_ needs: Needs) {
    guard !needs.loading else { return }

    NSApp.dockTile.badgeLabel = needs.rows.isEmpty ? nil : "\(needs.rows.count)"
    Notifications.deliver(needs)
  }

  static func leave() {
    NSApp.dockTile.badgeLabel = nil
    Notifications.clear()
  }

  static func signedOut() {
    ErrorReporting.stop()
  }

  static func update(needs: Needs, dashboard: Dashboard?, client: VisorClient?) {}

  static func index(_ dashboard: Dashboard) {}

  static func approved() {}

  static func wear(icon: String?) {}

  static func unregister(from client: VisorClient?) async {}

  #if DEBUG
    static func showDemo() {}
  #endif
}
