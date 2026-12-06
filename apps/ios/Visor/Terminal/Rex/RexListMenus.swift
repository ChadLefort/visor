import SwiftUI
import VisorKit

extension View {
  func rexSessionMenu(
    _ session: RexSessions.Session, workspace: RexWorkspace? = nil, on target: RexTarget? = nil,
    reorder: RexReorderPlace? = nil
  ) -> some View {
    modifier(RexSessionMenu(session: session, workspace: workspace, target: target, reorder: reorder))
  }

  func rexWindowMenu(
    _ window: RexSessions.Window, in session: RexSessions.Session, workspace: RexWorkspace? = nil,
    on target: RexTarget? = nil, reorder: RexReorderPlace? = nil
  ) -> some View {
    modifier(RexWindowMenu(window: window, session: session, workspace: workspace, target: target, reorder: reorder))
  }

  func visorShellMenu(_ id: String) -> some View { modifier(VisorShellMenu(id: id)) }

  func rexPaneMenu(
    _ pane: RexSessions.Pane, in session: RexSessions.Session, workspace: RexWorkspace? = nil,
    on target: RexTarget? = nil
  ) -> some View {
    modifier(RexPaneMenu(pane: pane, session: session, workspace: workspace, target: target))
  }
}

extension AppModel {
  @discardableResult
  func rexAct(
    _ what: String, session: String, block: String? = nil, _ action: RexAction, open: Bool = false,
    workspace: RexWorkspace? = nil, on target: RexTarget? = nil
  ) -> Task<Void, Never> {
    if let target {
      return startTerminal(what, on: target.member) { client in
        let pane = try await Self.act(client, session: session, block: block, action, then: target.refresh)

        return open ? pane.map { .rexTerminal(session: $0.session, block: $0.block, on: target.member) } : nil
      }
    }

    if let workspace {
      return Task {
        await attempt(what, on: workspace.client) { client in
          let pane = try await Self.act(client, session: session, block: block, action, then: workspace.load)

          if open, let pane {
            workspace.show(session: pane.session, block: pane.block)
          } else if !workspace.reconcileAfterChange(), case .rexTerminal = self.path.last {
            workspace.switching = false
            self.path.removeLast()
          }
        }
      }
    }

    return perform(what) { client in
      let pane = try await Self.act(client, session: session, block: block, action) { await self.rex.load(client) }

      if open, let pane { self.showRex(.rexTerminal(session: pane.session, block: pane.block)) }
    }
  }

  private static func act(
    _ client: VisorClient, session: String, block: String?, _ action: RexAction, then reload: () async -> Void
  ) async throws -> RexStart.Pane? {
    do {
      let pane = try await RexConnection.act(client, session: session, block: block, action)

      await reload()

      return pane
    } catch {
      await reload()

      throw error
    }
  }

  func openRex(session: String, block: String, workspace: RexWorkspace? = nil, on target: RexTarget? = nil) {
    if let workspace { return workspace.show(session: session, block: block) }

    showRex(.rexTerminal(session: session, block: block, on: target?.member))
  }

  func showRex(_ route: Route) {
    if case .rexTerminal = path.last { path[path.count - 1] = route } else { path.append(route) }
  }
}

private struct RexSessionMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let session: RexSessions.Session
  let workspace: RexWorkspace?
  let target: RexTarget?
  let reorder: RexReorderPlace?
  @State private var renaming = false
  @State private var closing = false

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          if let block = session.focused {
            Button("Open", systemImage: "arrow.up.forward.square") {
              app.openRex(session: session.id, block: block, workspace: workspace, on: target)
            }
          }

          Button("New window here", systemImage: "plus.square.on.square") {
            app.rexAct(
              "Couldn't open a Rex window", session: session.id, .command(.newTab), open: true, workspace: workspace,
              on: target)
          }

          Button("Rename", systemImage: "pencil") { renaming = true }
        }

        if let reorder { Section { RexReorderItems(place: reorder) } }

        Section {
          Button("Close session", systemImage: "xmark.rectangle", role: .destructive) { closing = true }
        }
      }
      .rexSwipes(closing: "Close session", close: { closing = true }, rename: { renaming = true })
      .sheet(isPresented: $renaming) {
        RenameSheet(
          "Rename session", name: session.label, placeholder: RexSessions.Session.unnamed, whenEmpty: rexNameWhenEmpty
        ) { name in
          app.rexAct(
            "Couldn't rename the session", session: session.id, .renameSession(name), workspace: workspace, on: target)
        }
      }
      .confirmationDialog("Close \(session.name)?", isPresented: $closing, titleVisibility: .visible) {
        Button("Close session", role: .destructive) {
          app.rexAct(
            "Couldn't close the session", session: session.id, .closeSession, workspace: workspace, on: target)
        }
      } message: {
        Text(
          session.windows.count == 1
            ? "Its window closes, with everything running in it."
            : "Its \(session.windows.count) windows close, with everything running in them.")
      }
  }
}

private struct RexWindowMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let window: RexSessions.Window
  let session: RexSessions.Session
  let workspace: RexWorkspace?
  let target: RexTarget?
  let reorder: RexReorderPlace?
  @State private var renaming = false

  private var number: Int { (session.windows.firstIndex { $0.id == window.id } ?? 0) + 1 }

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          if let block = window.shown {
            Button("Open", systemImage: "arrow.up.forward.square") {
              app.openRex(session: session.id, block: block, workspace: workspace, on: target)
            }
          }

          Button("Rename", systemImage: "pencil") { renaming = true }
        }

        Section { RexSplitItems(session: session.id, block: window.shown, workspace: workspace, target: target) }

        if let reorder { Section { RexReorderItems(place: reorder) } }

        if window.panes.count == 1, let only = window.panes.first {
          Section {
            RexMoveItems(
              pane: RexPaneDrag(session: session.id, block: only.id), session: session, workspace: workspace,
              target: target)
          }
        }

        Section {
          Button("Close window", systemImage: RexCommand.close.symbol, role: .destructive, action: close)
        }
      }
      .rexSwipes(closing: "Close window", close: close, rename: { renaming = true })
      .sheet(isPresented: $renaming) {
        RenameSheet(
          "Rename window", name: window.label, placeholder: window.unnamed(number), whenEmpty: rexNameWhenEmpty
        ) { name in
          app.rexAct(
            "Couldn't rename the window", session: session.id, .renameWindow(window.id, label: name),
            workspace: workspace, on: target)
        }
      }
  }

  private func close() {
    app.rexAct(
      "Couldn't close the window", session: session.id, .closeWindow(window.id), workspace: workspace, on: target)
  }
}

private struct VisorShellMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let id: String

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Button("Open", systemImage: "arrow.up.forward.square") { app.path.append(.terminal(id)) }
        Button("Close", systemImage: "xmark.square", role: .destructive) {
          app.perform("Couldn't close the shell") { client in try await ShellConnection(client: client, id: id).close()
          }
        }
      }
  }
}

private struct RexSplitItems: View {
  @Environment(AppModel.self) private var app
  let session: String
  let block: String?
  let workspace: RexWorkspace?
  let target: RexTarget?

  var body: some View {
    ForEach([RexCommand.splitRight, .splitDown], id: \.self) { split in
      Button(split.title.prefix(1).uppercased() + split.title.dropFirst(), systemImage: split.symbol) {
        app.rexAct(
          "Couldn't split the pane", session: session, block: block, .command(split), workspace: workspace, on: target)
      }
    }
  }
}

private struct RexPaneMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let pane: RexSessions.Pane
  let session: RexSessions.Session
  let workspace: RexWorkspace?
  let target: RexTarget?
  @State private var renaming = false

  private var number: Int {
    session.windows.lazy.compactMap { window in window.panes.firstIndex { $0.id == pane.id } }.first.map { $0 + 1 } ?? 1
  }

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          Button("Open", systemImage: "arrow.up.forward.square") {
            app.openRex(session: session.id, block: pane.id, workspace: workspace, on: target)
          }

          Button("Rename", systemImage: "pencil") { renaming = true }
        }

        Section { RexSplitItems(session: session.id, block: pane.id, workspace: workspace, target: target) }

        Section {
          RexMoveItems(
            pane: RexPaneDrag(session: session.id, block: pane.id), session: session, workspace: workspace,
            target: target)
        }

        Section {
          Button("Close pane", systemImage: RexCommand.close.symbol, role: .destructive, action: close)
        }
      }
      .rexSwipes(closing: "Close pane", close: close, rename: { renaming = true })
      .sheet(isPresented: $renaming) {
        RenameSheet("Rename pane", name: pane.label, placeholder: pane.unnamed(number), whenEmpty: rexNameWhenEmpty) {
          name in
          app.rexAct(
            "Couldn't rename the pane", session: session.id, .renameBlock(pane.id, label: name), workspace: workspace,
            on: target)
        }
      }
  }

  private func close() {
    app.rexAct(
      "Couldn't close the pane", session: session.id, block: pane.id, .command(.close), workspace: workspace,
      on: target)
  }
}

private let rexNameWhenEmpty = "Leave it empty for the name Rex gave it."

extension View {
  // oxlint-disable-next-line visor/comments
  // A swipe shows only on a row in a List or a swipe actions container, so the tabs grid's rows get none.
  fileprivate func rexSwipes(closing: String, close: @escaping () -> Void, rename: @escaping () -> Void) -> some View {
    iconSwipeActions(allowsFullSwipe: false) {
      Button(closing, systemImage: "xmark", role: .destructive, action: close).swipe(.destroy)
      Button("Rename", systemImage: "pencil", action: rename).swipe(.other)
    }
  }
}
