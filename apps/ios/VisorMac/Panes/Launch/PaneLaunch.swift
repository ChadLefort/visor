import SwiftUI
import VisorKit

extension View {
  // oxlint-disable-next-line visor/comments -- launch arguments passed by the screenshot capture scripts
  /// For screenshots. `-openPanes "row(/chat/KEY*@0.57,column(/todos@0.44,terminal:sample))"` lays panes out at launch:
  /// `row` and `column` nest, a leaf is a deep link's path, a place's name, `terminal` (a new shell), `terminal:/a/folder` (one opened there), `terminal:pane-…` (a shell the server already has), `terminal:sample`, `newchat` or `new`, `@` sets a
  /// share and `*` the focused pane. `-paneWorkspaces "Morning,Review,Ship"` names the tabs, the first being the one
  /// shown. `-paneState` is `hover:2` (pane 2 as under the pointer), `divider:0:0.5` (divider 0 mid-drag at that
  /// share), `maximized`, `map` (the pane map open), `drag:calendar:2:down` (that place dragged off the rail and held
  /// over the lower side of pane 2, or of the whole layout for pane 0) or `drop:calendar:2:down` (the same, let go).
  /// `-paneFloat 2` opens with pane 2 in a window of its own.
  func panesAtLaunch() -> some View {
    #if DEBUG
      modifier(PanesAtLaunch())
    #else
      self
    #endif
  }
}

#if DEBUG
  enum PaneLaunchWindow {
    // oxlint-disable-next-line visor/comments -- the capture scripts resize the window after it opens
    /// The capture scripts size the window after it opens, and a state posed before then is posed for the wrong room.
    static var sized: Bool {
      guard let size = CaptureFrame.size else { return true }

      return NSApp.windows.contains { $0.isVisible && abs($0.frame.width - size.width) < 1 }
    }
  }

  private struct PanesAtLaunch: ViewModifier {
    @Environment(AppModel.self) private var app
    @State private var opened = false
    @State private var dropped = false

    // oxlint-disable-next-line visor/comments -- the capture scripts resize the window after it opens
    /// The capture scripts size the window once it's up, so the posed state is set again whenever the panes' room
    /// changes.
    func body(content: Content) -> some View {
      content
        .task(id: app.dashboard != nil) { open() }
        .task(id: [PaneStore.shared.area.width, PaneStore.shared.area.height, opened ? 1 : 0]) {
          try? await Task.sleep(for: .milliseconds(600))

          guard opened, !Task.isCancelled, PaneLaunchWindow.sized else { return }

          pose(UserDefaults.standard.string(forKey: "paneState") ?? "", .shared)
          float(UserDefaults.standard.integer(forKey: "paneFloat"), .shared)
        }
    }

    private func open() {
      let defaults = UserDefaults.standard
      let store = PaneStore.shared

      guard !opened, app.dashboard != nil else { return }

      opened = true

      let names = (defaults.string(forKey: "paneWorkspaces") ?? "").split(separator: ",").map(String.init)
      let text = defaults.string(forKey: "openPanes").flatMap(PaneLayoutText.init)

      guard text != nil || !names.isEmpty else { return }

      let home = PaneID()
      let root = text?.root ?? .leaf(home)
      var models: [PaneID: PaneModel] = [:]

      for (pane, leaf) in text?.leaves ?? [home: "home"] { models[pane] = model(pane, leaf) }

      guard let first = PaneWorkspace(name: names.first ?? "1", root: root, focused: text?.focused) else { return }

      beside(first, text?.leaves ?? [:], models)

      var workspaces = [first]

      for name in names.dropFirst() {
        let pane = PaneModel(showing: .page)

        models[pane.id] = pane
        workspaces.append(PaneWorkspace(name: name, pane: pane.id))
      }

      _ = store.adopt(PaneLayout(workspaces: workspaces, shown: first.id, contents: [:]), models: models)
    }

    private func beside(_ workspace: PaneWorkspace, _ leaves: [PaneID: String], _ models: [PaneID: PaneModel]) {
      let frames = workspace.frames(in: CGRect(x: 0, y: 0, width: 4000, height: 4000)).panes

      for (before, pane) in zip(workspace.panes, workspace.panes.dropFirst()) where leaves[pane] == "new" {
        let below = (frames[before]?.maxY ?? 0) <= (frames[pane]?.minY ?? 0)

        models[pane]?.origin = PaneModel.Origin(pane: before, side: below ? .down : .right)
      }
    }

    private func model(_ pane: PaneID, _ leaf: String) -> PaneModel {
      switch leaf {
      case "new": return PaneModel(id: pane, showing: .empty)
      case "newchat": return PaneModel(id: pane, showing: .newChat)
      case "terminal": return PaneModel(id: pane, content: .terminal(shell: ""))
      case "terminal:sample": return PaneModel(id: pane, showing: .terminal(TerminalPaneModel(source: .sample)))
      case let leaf where leaf.hasPrefix("terminal:"):
        let asked = String(leaf.dropFirst("terminal:".count))

        return PaneModel(
          id: pane, content: asked.hasPrefix("/") ? .terminal(shell: "", folder: asked) : .terminal(shell: asked))
      default:
        let model = PaneModel(id: pane, showing: .page)

        let routes = Place(rawValue: leaf)?.path ?? PaneRoutes.pages(leaf, app: app)

        model.navigation.show(routes, among: app.tabs)

        return model
      }
    }

    // oxlint-disable-next-line visor/comments -- a screenshot run's windows never take the keys
    /// Once only, since this runs again when the window is sized, and without the keys, which a screenshot run's
    /// windows never take.
    private func float(_ number: Int, _ store: PaneStore) {
      let panes = store.shown.panes

      if store.floating.isEmpty, panes.indices.contains(number - 1) {
        PaneWindows.shared.float(panes[number - 1], keys: false)
      }
    }

    private func pose(_ state: String, _ store: PaneStore) {
      let parts = state.split(separator: ":").map(String.init)

      switch parts.first {
      case "maximized":
        if store.shown.maximized == nil { store.toggleMaximized() }
      case "hover":
        let panes = store.shown.panes

        store.hoverForCapture = parts.dropFirst().first.flatMap { Int($0) }.flatMap {
          panes.indices.contains($0 - 1) ? panes[$0 - 1] : nil
        }
      case "divider":
        let dividers = store.shown.frames(in: store.bounds).dividers

        guard parts.count == 3, let at = Int(parts[1]), let share = Double(parts[2]), dividers.indices.contains(at)
        else { return }

        store.animates = false
        store.resize(dividers[at], to: share)
        store.animates = true

        if let moved = store.shown.frames(in: store.bounds).dividers.first(where: {
          $0.path == dividers[at].path && $0.index == dividers[at].index
        }) {
          store.divider = PaneDividerMark(
            frame: moved.frame, axis: moved.axis, dragging: true,
            leading: Int((moved.share(at: moved.middle, gap: PaneFrames.gap) * 100).rounded()))
        }
      case "map":
        if !PaneMap.shared.open { PaneMap.shared.show() }
      case "drag", "drop":
        let panes = store.shown.panes

        guard !dropped, parts.count == 4, let place = Place(rawValue: parts[1]), let at = Int(parts[2]),
          at == 0 || panes.indices.contains(at - 1), let side = PaneSide(rawValue: parts[3])
        else { return }

        PaneDrag.shared.pose(place, over: at == 0 ? nil : panes[at - 1], side)

        if parts[0] == "drop" {
          dropped = true
          PaneDrag.shared.release()
        }
      default: break
      }
    }
  }
#endif
