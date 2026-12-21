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
    if focusing {
      DeskMotion.panel {
        sidebarShown = treeHidden
        focusing = false
      }
    } else {
      sidebarShown = treeHidden
    }
  }

  func focus(_ on: Bool) {
    DeskMotion.panel { focusing = on }
  }

  func search() {
    focusing = false
    sidebarShown = true
    searching = true
  }

  func load(_ dashboard: Dashboard?) {
    guard let dashboard, dashboard.keyPreferences != preferences else { return }

    preferences = dashboard.keyPreferences
    VimFocus.shared.vimChanged(preferences.vim)
  }

  func setVim(_ on: Bool, app: AppModel) async {
    do {
      let saved = try await app.ownClient().saveVim(on)

      preferences = KeyPreferences(keys: preferences.keys, vim: saved)
      VimFocus.shared.vimChanged(saved)
    } catch {
      app.failure = "Couldn't turn Vim keys \(on ? "on" : "off"): \(error.localizedDescription)"
    }
  }
}
