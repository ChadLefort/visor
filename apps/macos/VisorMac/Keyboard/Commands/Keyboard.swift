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

  var treeHidden: Bool { focusing || !sidebarShown }

  func show(_ columns: NavigationSplitViewVisibility) {
    if !focusing { sidebarShown = columns != .detailOnly }
  }

  func toggleSidebar() {
    sidebarShown = treeHidden
    focusing = false
  }

  func focus(_ on: Bool) { focusing = on }

  func search() {
    focusing = false
    sidebarShown = true
    searching = true
  }

  func load(_ dashboard: Dashboard?) {
    guard let dashboard, dashboard.keyPreferences != preferences else { return }

    preferences = dashboard.keyPreferences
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
