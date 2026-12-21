import AppKit
import SwiftUI
import VisorKit

@Observable
final class Keyboard {
  static let shared = Keyboard()

  private(set) var preferences = KeyPreferences()
  var leading: [KeyChord] = []
  var guideOpen = false
  var sidebarShown = true
  var focusing = false
  var searching = false

  private init() {}

  var history: History { PaneStore.shared.active.history }

  var columns: NavigationSplitViewVisibility { focusing ? .detailOnly : .all }

  var treeHidden: Bool { focusing || !sidebarShown }

  func show(_ columns: NavigationSplitViewVisibility) {
    if columns != .detailOnly {
      sidebarShown = true
      focusing = false
    } else if !focusing {
      sidebarShown = false
    }
  }

  func toggleSidebar() {
    sidebarShown = treeHidden
    focusing = false
  }

  func search() {
    focusing = false
    sidebarShown = true
    searching = true
  }

  func load(_ dashboard: Dashboard?) {
    if let dashboard { preferences = dashboard.keyPreferences }
  }

  func setVim(_ on: Bool, app: AppModel) async {
    do {
      let saved = try await app.ownClient().saveVim(on)

      preferences = KeyPreferences(keys: preferences.keys, vim: saved)
    } catch {
      app.failure = "Couldn't turn Vim keys \(on ? "on" : "off"): \(error.localizedDescription)"
    }
  }
}
