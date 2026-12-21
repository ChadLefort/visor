import Foundation
import SwiftUI
import VisorKit

extension View {
  func savesSelection() -> some View {
    modifier(SavedSelection())
  }
}

private struct Selection: Codable, Equatable {
  let place: Place
  let conversation: String?
}

private struct SavedSelection: ViewModifier {
  @Environment(AppModel.self) private var app
  @AppStorage(AccountDefaults.key("macSelection")) private var saved = Data()
  @State private var restored: Set<URL> = []

  func body(content: Content) -> some View {
    content
      .onChange(of: shown) { _, now in
        guard let origin = app.server?.origin, restored.contains(origin), let now else { return }

        var all = selections

        all[origin.absoluteString] = now
        saved = (try? JSONEncoder().encode(all)) ?? saved
      }
      .task(id: Ready(origin: app.server?.origin, loaded: app.dashboard != nil, places: app.tabs, moved: moved)) {
        restore()
      }
  }

  private struct Ready: Equatable {
    let origin: URL?
    let loaded: Bool
    let places: [Place]
    let moved: Bool
  }

  private var moved: Bool {
    PaneStore.shared.chrome || app.tab != .home || !app.paths.values.allSatisfy(\.isEmpty)
  }

  private var shown: Selection? {
    let sidebar = PaneStore.shared.sidebar

    guard case .conversation(let key)? = sidebar.path.last else {
      return sidebar.path.isEmpty ? Selection(place: sidebar.place, conversation: nil) : nil
    }

    return Selection(place: sidebar.place, conversation: key)
  }

  private var selections: [String: Selection] {
    (try? JSONDecoder().decode([String: Selection].self, from: saved)) ?? [:]
  }

  private func restore() {
    guard let origin = app.server?.origin, app.dashboard != nil, !restored.contains(origin) else { return }

    #if DEBUG
      if let routes = launchRoutes {
        guard opens(routes) || moved else { return }

        restored.insert(origin)

        return openAtLaunch()
      }
    #endif

    let returning = app.viewing == nil && UserDefaults.standard.string(forKey: AppModel.shownInstanceKey) != nil

    guard !returning, !moved, let selection = selections[origin.absoluteString] else {
      restored.insert(origin)

      return
    }

    let routes = selection.place.path + (selection.conversation.map { [.conversation($0)] } ?? [])

    guard opens(routes) else { return }

    restored.insert(origin)
    app.show(routes)
  }

  private func opens(_ routes: [Route]) -> Bool {
    routes.first.flatMap(Place.init(root:)).map(app.tabs.contains) ?? true
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- launch arguments passed by the screenshot capture scripts
    // For screenshots: `-openRoute /github/owner/repo/pull/7` opens a deep link's path at launch, once its place opens,
    // `-openConversation KEY` one conversation, `-openPalette YES` Go to, `-openSettings YES` Settings (with
    // `-settings.page TITLE` picking its section), `-openKeyGuide YES` the key guide, `-focusMode YES` focus mode,
    // `-leaderKeys "Space w"` which-key after those presses, `-sidebarSearch TEXT` a search in the sidebar, and
    // `-sidebarHidden YES` the sidebar folded to its rail. `-openTerminal` is TerminalLaunch's.
    private var launchRoutes: [Route]? {
      let defaults = UserDefaults.standard

      if let link = launchLink { return link.routes ?? [] }

      let asked = [
        "openConversation", "openPalette", "openSettings", "openKeyGuide", "focusMode", "leaderKeys", "sidebarSearch",
        "sidebarHidden", "openTerminal", "openPanes", "paneState", "paneWorkspaces",
      ].contains { defaults.object(forKey: $0) != nil }

      return asked ? [] : nil
    }

    private func openAtLaunch() {
      let keyboard = Keyboard.shared

      app.paletteOpen = UserDefaults.standard.bool(forKey: "openPalette")
      keyboard.guideOpen = UserDefaults.standard.bool(forKey: "openKeyGuide")
      keyboard.focusing = UserDefaults.standard.bool(forKey: "focusMode")
      keyboard.sidebarShown = !UserDefaults.standard.bool(forKey: "sidebarHidden")
      keyboard.leading = UserDefaults.standard.string(forKey: "leaderKeys").flatMap(KeyMap.sequence) ?? []

      if let key = UserDefaults.standard.string(forKey: "openConversation") {
        app.showConversation(key)
      } else if let link = launchLink {
        app.open(link)
      }

      if UserDefaults.standard.bool(forKey: "openSettings") { app.showSettings() }
    }

    // oxlint-disable-next-line visor/comments -- -openRoute is passed by the screenshot capture scripts
    /// The deep link `-openRoute` names, with or without its leading slash.
    private var launchLink: DeepLink? {
      guard let path = UserDefaults.standard.string(forKey: "openRoute") else { return nil }

      return DeepLink.fromPath(path.hasPrefix("/") ? path : "/" + path)
    }
  #endif
}
