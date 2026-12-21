import SwiftUI
import VisorKit

#if DEBUG
  import notify
#endif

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

    private struct LaunchReady: Equatable {
      let loaded: Bool
      let tabs: [Place]
    }

    // oxlint-disable-next-line visor/comments -- the capture scripts resize the window after it opens
    /// The capture scripts size the window once it's up, so the posed state is set again whenever the panes' room
    /// changes.
    func body(content: Content) -> some View {
      content
        .task(id: LaunchReady(loaded: app.dashboard != nil, tabs: app.tabs)) { await open() }
        .task(id: [PaneStore.shared.area.width, PaneStore.shared.area.height, opened ? 1 : 0]) {
          try? await Task.sleep(for: .milliseconds(600))

          guard opened, !Task.isCancelled, PaneLaunchWindow.sized else { return }

          PaneMotionProbe.shared.install()
          PaneFloatDragDriver.shared.install()
          pose(UserDefaults.standard.string(forKey: "paneState") ?? "", .shared)
          float(UserDefaults.standard.integer(forKey: "paneFloat"), .shared)
        }
    }

    private func open() async {
      let defaults = UserDefaults.standard
      let store = PaneStore.shared

      guard !opened, app.dashboard != nil else { return }

      let names = (defaults.string(forKey: "paneWorkspaces") ?? "").split(separator: ",").map(String.init)
      let text = defaults.string(forKey: "openPanes").flatMap(PaneLayoutText.init)

      if let leaves = text?.leaves.values, needsGithub(leaves), !app.tabs.contains(.github) {
        try? await Task.sleep(for: .seconds(2))

        guard !Task.isCancelled, !opened else { return }
      }

      opened = true

      guard text != nil || !names.isEmpty else { return }

      let home = PaneID()
      let root = text?.root ?? .leaf(home)
      let rexSessions = await loadRexIfNeeded(text?.leaves.values)
      var models: [PaneID: PaneModel] = [:]

      for (pane, leaf) in text?.leaves ?? [home: "home"] { models[pane] = model(pane, leaf, rex: rexSessions) }

      guard let first = PaneWorkspace(name: names.first ?? "", root: root, focused: text?.focused) else { return }

      beside(first, text?.leaves ?? [:], models)

      var workspaces = [first]

      for name in names.dropFirst() {
        let pane = PaneModel(showing: .page)

        models[pane.id] = pane
        workspaces.append(PaneWorkspace(name: name, pane: pane.id))
      }

      _ = store.adopt(PaneLayout(workspaces: workspaces, shown: first.id, contents: [:]), models: models)
    }

    private func needsGithub(_ leaves: Dictionary<PaneID, String>.Values) -> Bool {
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

    private func loadRexIfNeeded(_ leaves: Dictionary<PaneID, String>.Values?) async -> RexSessions? {
      guard let leaves, leaves.contains(where: { $0.hasPrefix("rex:") }),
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
          PaneDividerOverlay.shared.set(
            PaneDividerMark(
              frame: moved.frame, axis: moved.axis, dragging: true,
              leading: Int((moved.share(at: moved.middle, gap: PaneFrames.gap) * 100).rounded())))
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

  // oxlint-disable-next-line visor/comments -- Darwin notifications drive floating-window drag captures in the background
  private final class PaneFloatDragDriver {
    static let shared = PaneFloatDragDriver()

    private static let dragName = "com.visor.mac.pane-float-drag"
    private static let dropName = "com.visor.mac.pane-float-drop"

    private var installed = false
    private var dragToken: Int32 = 0
    private var dropToken: Int32 = 0
    private var held: (window: PaneWindow, end: CGPoint)?
    private var eventNumber = 100

    func install() {
      guard !installed, CaptureFrame.size != nil else { return }

      installed = true
      notify_register_dispatch(Self.dragName, &dragToken, .main) { _ in
        MainActor.assumeIsolated { PaneFloatDragDriver.shared.startDrag() }
      }
      notify_register_dispatch(Self.dropName, &dropToken, .main) { _ in
        MainActor.assumeIsolated { PaneFloatDragDriver.shared.dropDrag() }
      }
    }

    private func startDrag() {
      guard let pane = PaneStore.shared.floating.first?.pane,
        let window = PaneWindows.shared.floatingWindow(for: pane),
        let main = PaneWindows.main
      else { return }

      let startLocal = CGPoint(x: (window.frame.width * 0.45).rounded(), y: window.frame.height - 24)
      let startScreen = window.convertPoint(toScreen: startLocal)
      let endScreen = CGPoint(x: main.frame.maxX - 140, y: main.frame.midY)

      held = (window, endScreen)

      if let down = mouseEvent(.leftMouseDown, in: window, at: startLocal) { window.sendEvent(down) }

      Task { @MainActor in
        let steps = 20

        for step in 1...steps {
          let t = Double(step) / Double(steps)
          let point = CGPoint(
            x: startScreen.x + (endScreen.x - startScreen.x) * t,
            y: startScreen.y + (endScreen.y - startScreen.y) * t)
          let local = window.convertPoint(fromScreen: point)

          if let drag = self.mouseEvent(.leftMouseDragged, in: window, at: local) { window.sendEvent(drag) }

          try? await Task.sleep(for: .milliseconds(16))
        }
      }
    }

    private func dropDrag() {
      guard let held else { return }

      self.held = nil

      let local = held.window.convertPoint(fromScreen: held.end)

      if let up = mouseEvent(.leftMouseUp, in: held.window, at: local) { held.window.sendEvent(up) }
    }

    private func mouseEvent(_ type: NSEvent.EventType, in window: NSWindow, at location: CGPoint) -> NSEvent? {
      eventNumber += 1

      return NSEvent.mouseEvent(
        with: type, location: location, modifierFlags: [], timestamp: CACurrentMediaTime(),
        windowNumber: window.windowNumber, context: nil, eventNumber: eventNumber, clickCount: 1, pressure: 1)
    }
  }
#endif
