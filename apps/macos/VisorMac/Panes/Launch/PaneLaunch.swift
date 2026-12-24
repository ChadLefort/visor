import SwiftUI
import VisorKit

extension View {
  // oxlint-disable-next-line visor/comments -- launch arguments passed by the bench
  /// For the bench. `-openPanes "row(/chat/KEY*@0.57,column(/todos@0.44,terminal:sample))"` lays panes out at launch,
  /// and `-paneWorkspaces "Morning,Review,Ship"` names the tabs, the first being the one shown. A `;` starts the next
  /// tab's layout, and a tab without one is a page.
  func panesAtLaunch() -> some View {
    #if DEBUG
      modifier(PanesAtLaunch())
    #else
      self
    #endif
  }
}

#if DEBUG
  private struct PanesAtLaunch: ViewModifier {
    @Environment(AppModel.self) private var app
    @State private var opened = false

    private struct LaunchReady: Equatable {
      let loaded: Bool
      let tabs: [Place]
    }

    func body(content: Content) -> some View {
      content
        .task(id: LaunchReady(loaded: app.dashboard != nil, tabs: app.tabs)) { await open() }
    }

    private func open() async {
      let defaults = UserDefaults.standard
      let store = PaneStore.shared

      guard !opened, app.dashboard != nil else { return }

      let names = (defaults.string(forKey: "paneWorkspaces") ?? "").split(separator: ",").map(String.init)
      let layouts = PaneLayoutText.tabs(defaults.string(forKey: "openPanes") ?? "")
      let leaves = layouts.flatMap { $0?.leaves.values.map(\.self) ?? [] }

      if needsGithub(leaves), !app.tabs.contains(.github) {
        try? await Task.sleep(for: .seconds(2))

        guard !Task.isCancelled, !opened else { return }
      }

      opened = true

      guard !leaves.isEmpty || !names.isEmpty else { return }

      let rexSessions = await loadRexIfNeeded(leaves)
      var models: [PaneID: PaneModel] = [:]
      var workspaces: [PaneWorkspace] = []

      for at in 0..<max(names.count, layouts.count) {
        let name = names.indices.contains(at) ? names[at] : ""

        guard let layout = layouts.indices.contains(at) ? layouts[at] : nil else {
          let pane = PaneModel(showing: .page)

          models[pane.id] = pane
          workspaces.append(PaneWorkspace(name: name, pane: pane.id))

          continue
        }

        for (pane, leaf) in layout.leaves { models[pane] = model(pane, leaf, rex: rexSessions) }

        guard let workspace = PaneWorkspace(name: name, root: layout.root, focused: layout.focused) else { continue }

        beside(workspace, layout.leaves, models)
        workspaces.append(workspace)
      }

      guard let first = workspaces.first else { return }

      _ = store.adopt(PaneLayout(workspaces: workspaces, shown: first.id, contents: [:]), models: models)
    }

    private func needsGithub(_ leaves: [String]) -> Bool {
      leaves.contains { leaf in
        let routes = Place(rawValue: leaf)?.path ?? PaneRoutes.pages(leaf, app: app)

        return routes.first.flatMap(Place.init(root:)) == .github
      }
    }

    private func beside(_ workspace: PaneWorkspace, _ leaves: [PaneID: String], _ models: [PaneID: PaneModel]) {
      let frames = workspace.frames(in: CGRect(x: 0, y: 0, width: 4000, height: 4000)).panes

      for (before, pane) in zip(workspace.panes, workspace.panes.dropFirst()) where leaves[pane] == "new" {
        let below = (frames[before]?.maxY ?? 0) <= (frames[pane]?.minY ?? 0)

        models[pane]?.origin = PaneModel.Origin(pane: before, side: below ? .down : .right)
      }
    }

    private func loadRexIfNeeded(_ leaves: [String]) async -> RexSessions? {
      guard leaves.contains(where: { $0.hasPrefix("rex:") }),
        let client = try? await app.paneClient(nil)
      else { return nil }

      return try? await RexConnection.sessions(client)
    }

    private func model(_ pane: PaneID, _ leaf: String, rex: RexSessions?) -> PaneModel {
      switch leaf {
      case "new": return PaneModel(id: pane, showing: .empty)
      case "newchat": return PaneModel(id: pane, showing: .newChat)
      case "browser": return PaneModel(id: pane, content: .browser())
      case let leaf where leaf.hasPrefix("browser:"):
        return PaneModel(id: pane, content: .browser(conversation: String(leaf.dropFirst("browser:".count))))
      case "device": return PaneModel(id: pane, content: .device())
      case let leaf where leaf.hasPrefix("device:"):
        return PaneModel(id: pane, content: .device(conversation: String(leaf.dropFirst("device:".count))))
      case "terminal": return PaneModel(id: pane, content: .terminal(shell: ""))
      case "terminal:sample": return PaneModel(id: pane, showing: .terminal(TerminalPaneModel(source: .sample)))
      case let leaf where leaf.hasPrefix("rex:"):
        return rexModel(pane, spec: String(leaf.dropFirst("rex:".count)), rex: rex)
      case let leaf where leaf.hasPrefix("terminal:"):
        let asked = String(leaf.dropFirst("terminal:".count))

        return PaneModel(
          id: pane, content: asked.hasPrefix("/") ? .terminal(shell: "", folder: asked) : .terminal(shell: asked))
      default:
        let model = PaneModel(id: pane, showing: .page)
        let routes = Place(rawValue: leaf)?.path ?? PaneRoutes.pages(leaf, app: app)

        if let first = routes.first, let place = Place(root: first) {
          model.navigation.tab = place
          model.navigation.paths[place] = Array(routes.dropFirst())
        } else {
          model.navigation.show(routes, among: app.tabs)
        }

        return model
      }
    }

    private func rexModel(_ pane: PaneID, spec: String, rex: RexSessions?) -> PaneModel {
      let parts = spec.split(separator: "/", maxSplits: 1).map(String.init)

      if parts.count == 2 {
        return PaneModel(id: pane, content: .rex(machine: nil, session: parts[0], window: parts[1]))
      }

      if let sessions = rex?.sessions {
        for session in sessions {
          if let window = session.windows.first(where: { $0.id == spec || $0.label == spec }) {
            return PaneModel(id: pane, content: .rex(machine: nil, session: session.id, window: window.id))
          }
        }

        if let index = Int(spec), let session = sessions.first, session.windows.indices.contains(index - 1) {
          return PaneModel(
            id: pane, content: .rex(machine: nil, session: session.id, window: session.windows[index - 1].id))
        }

        if let session = sessions.first, let window = session.windows.first {
          return PaneModel(id: pane, content: .rex(machine: nil, session: session.id, window: window.id))
        }
      }

      return PaneModel(id: pane, showing: .empty)
    }
  }
#endif
