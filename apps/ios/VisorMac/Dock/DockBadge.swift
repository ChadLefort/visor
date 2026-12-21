import AppKit
import VisorKit

enum DockBadge {
  static func update(needs: Needs) {
    guard !needs.loading else { return }

    NSApp.dockTile.badgeLabel = needs.rows.isEmpty ? nil : "\(needs.rows.count)"
  }

  static func clear() {
    NSApp.dockTile.badgeLabel = nil
  }
}
