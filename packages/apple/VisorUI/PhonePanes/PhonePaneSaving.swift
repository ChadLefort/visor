#if os(iOS)
  import SwiftUI
  import VisorKit

  enum SavedPhonePanes {
    private static let key = AccountDefaults.key("phonePanes")

    private static var off: Bool {
      #if DEBUG
        DemoMode.server != nil && !DemoMode.keepsPanes
      #else
        false
      #endif
    }

    private static var layouts: [String: PaneLayout] {
      get {
        UserDefaults.standard.data(forKey: key).flatMap {
          try? JSONDecoder().decode([String: PaneLayout].self, from: $0)
        }
          ?? [:]
      }
      set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: key) }
    }

    static func read(for origin: URL) -> PhonePaneStore.Kept? {
      guard !off, let saved = layouts[origin.absoluteString],
        let layout = saved.workspaces.first.flatMap(PhonePaneLayout.init)
      else { return nil }

      let pages = layout.panes.map { pane in
        guard case .page(let name, let paths)? = saved.contents[pane.raw], let place = Place(rawValue: name) else {
          return (pane, Navigation())
        }

        return (pane, Navigation(tab: place, paths: [place: paths.compactMap(PaneRoutes.route)]))
      }

      return PhonePaneStore.Kept(layout: layout, pages: Dictionary(uniqueKeysWithValues: pages))
    }

    static func write(_ layout: PaneLayout?, for origin: URL) {
      guard !off, layouts[origin.absoluteString] != layout else { return }

      layouts[origin.absoluteString] = layout
    }
  }

  extension PhonePaneStore {
    var saved: PaneLayout? {
      let empty = panes.filter { $0.asking == .empty }.map(\.id)
      let workspace = layout.without(empty).workspace

      guard workspace.panes.count > 1 else { return nil }

      let pages = panes.filter { !empty.contains($0.id) }.map { pane in
        let paths = (pane.paths[pane.place] ?? []).map(PaneRoutes.path).prefix { $0 != nil }

        return (pane.id.raw, PaneContent.page(place: pane.place.rawValue, paths: paths.compactMap(\.self)))
      }

      return PaneLayout(
        workspaces: [workspace], shown: workspace.id, contents: Dictionary(uniqueKeysWithValues: pages))
    }

    func strays(from tabs: [Place]) -> Bool { panes.count > 1 && panes.contains { !tabs.contains($0.place) } }

    func bringHome(from tabs: [Place]) {
      for pane in panes where !tabs.contains(pane.place) { pane.navigation.tab = .home }
    }

    func save() {
      if let origin { SavedPhonePanes.write(saved, for: origin) }
    }
  }

  extension View {
    func savesPanes() -> some View { modifier(PhonePanesSaved()) }
  }

  private struct PhonePanesSaved: ViewModifier {
    private static let settle = Duration.milliseconds(500)

    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
      let panes = app.panes

      content
        .task(id: panes.dragging ? nil : panes.saved) {
          try? await Task.sleep(for: Self.settle)

          if !Task.isCancelled, !panes.dragging { panes.save() }
        }
        .onChange(of: panes.strays(from: app.tabs), initial: true) { panes.bringHome(from: app.tabs) }
    }
  }
#endif
