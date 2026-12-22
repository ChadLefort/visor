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
  @Environment(PaneStore.self) private var paneStore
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
    paneStore.chrome || app.tab != .home || !app.paths.values.allSatisfy(\.isEmpty)
  }

  private var shown: Selection? {
    let sidebar = paneStore.sidebar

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
      if skipsRestoreForLaunch {
        restored.insert(origin)

        return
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
    private var skipsRestoreForLaunch: Bool {
      let defaults = UserDefaults.standard

      return defaults.object(forKey: "openPanes") != nil || defaults.object(forKey: "paneWorkspaces") != nil
    }
  #endif
}
