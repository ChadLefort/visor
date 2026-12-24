import Foundation
import SwiftUI
import VisorKit

extension View {
  func savesSelection() -> some View {
    modifier(SavedSelection())
  }
}

private struct Selection: Codable, Equatable {
  static let key = AccountDefaults.key("macSelection")

  let place: Place
  let conversation: String?

  static func all(in saved: Data) -> [String: Selection] {
    (try? JSONDecoder().decode([String: Selection].self, from: saved)) ?? [:]
  }
}

/// The page the window last showed, opened again unless something else was opened first: a link, a linked Visor or
/// panes.
enum SavedPage {
  /// Whether there's nothing left to open. A place that can't be reached yet may come later.
  @discardableResult
  static func restore(in store: PaneStore) -> Bool {
    let app = store.app

    guard let origin = app.server?.origin, app.dashboard != nil else { return false }

    #if DEBUG
      if skipsRestoreForLaunch { return true }
    #endif

    let returning = app.viewing == nil && UserDefaults.standard.string(forKey: AppModel.shownInstanceKey) != nil
    let saved = UserDefaults.standard.data(forKey: Selection.key).map(Selection.all) ?? [:]

    guard !returning, !moved(store), let selection = saved[origin.absoluteString] else { return true }

    let routes = selection.place.path + (selection.conversation.map { [.conversation($0)] } ?? [])

    guard opens(routes, app) else { return false }

    store.docked.history.saw(store.docked.navigation.spot(among: app.tabs))
    app.show(routes)

    return true
  }

  fileprivate static func moved(_ store: PaneStore) -> Bool {
    store.chrome || store.app.tab != .home || !store.app.paths.values.allSatisfy(\.isEmpty)
  }

  private static func opens(_ routes: [Route], _ app: AppModel) -> Bool {
    routes.first.flatMap(Place.init(root:)).map(app.tabs.contains) ?? true
  }

  #if DEBUG
    private static var skipsRestoreForLaunch: Bool {
      let defaults = UserDefaults.standard

      return defaults.object(forKey: "openPanes") != nil || defaults.object(forKey: "paneWorkspaces") != nil
    }
  #endif
}

private struct SavedSelection: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @AppStorage(Selection.key) private var saved = Data()
  @State private var restored: Set<URL> = []

  func body(content: Content) -> some View {
    content
      .onChange(of: shown) { _, now in
        guard let origin = app.server?.origin, restored.contains(origin), let now else { return }

        var all = Selection.all(in: saved)

        all[origin.absoluteString] = now
        saved = (try? JSONEncoder().encode(all)) ?? saved
      }
      .task(
        id: Ready(
          origin: app.server?.origin, loaded: app.dashboard != nil, places: app.tabs,
          moved: SavedPage.moved(paneStore))
      ) {
        guard let origin = app.server?.origin, !restored.contains(origin), SavedPage.restore(in: paneStore) else {
          return
        }

        restored.insert(origin)
      }
  }

  private struct Ready: Equatable {
    let origin: URL?
    let loaded: Bool
    let places: [Place]
    let moved: Bool
  }

  private var shown: Selection? {
    let sidebar = paneStore.sidebar

    guard case .conversation(let key)? = sidebar.path.last else {
      return sidebar.path.isEmpty ? Selection(place: sidebar.place, conversation: nil) : nil
    }

    return Selection(place: sidebar.place, conversation: key)
  }
}
