import AppKit
import VisorKit

enum Surfaces: AppSurfaces {
  static func arrived(_ needs: Needs) {
    guard !needs.loading else { return }

    DockBadge.update(needs: needs)
    Notifications.deliver(needs)
  }

  static func wear(_ theme: VisorTheme?) { DockIcon.wear(theme) }

  static func leave() {
    DockBadge.clear()
    Notifications.clear()
  }

  static func signedOut() {
    ErrorReporting.stop()
  }
}
