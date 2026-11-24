import SwiftUI
import VisorKit

extension View {
  func rexSessionMenu(_ session: RexSessions.Session) -> some View { modifier(RexSessionMenu(session: session)) }

  func rexWindowMenu(_ window: RexSessions.Window, in session: RexSessions.Session) -> some View {
    modifier(RexWindowMenu(window: window, session: session))
  }

  func visorShellMenu(_ id: String) -> some View { modifier(VisorShellMenu(id: id)) }

  /// A pane of a split tab: what its tab's menu offers, for this pane.
  func rexPaneMenu(_ pane: RexSessions.Pane, in session: RexSessions.Session) -> some View {
    modifier(RexPaneMenu(pane: pane, session: session))
  }
}

extension AppModel {
  /// Runs a Rex action from the terminal list and reads the list again, whether it worked or not, so
  /// the list shows what Rex has now. With `open`, the pane it gives opens.
  func rexAct(_ what: String, session: String, block: String? = nil, _ action: RexAction, open: Bool = false) {
    perform(what) { client in
      let pane: (session: String, block: String)?

      do {
        pane = try await RexConnection.act(client, session: session, block: block, action)
      } catch {
        await self.rex.load(client)
        throw error
      }

      await self.rex.load(client)

      if open, let pane { self.path.append(.rexTerminal(session: pane.session, block: pane.block)) }
    }
  }
}

private struct RexSessionMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let session: RexSessions.Session
  @State private var renaming = false
  @State private var closing = false
  @State private var name = ""

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          if let block = app.rex.sessions?.focused(in: session.id) {
            Button("Open", systemImage: "arrow.up.forward.square") {
              app.path.append(.rexTerminal(session: session.id, block: block))
            }
          }

          Button("New window here", systemImage: "plus.square.on.square") {
            app.rexAct("Couldn't open a Rex window", session: session.id, .command(.newTab), open: true)
          }

          Button("Rename", systemImage: "pencil") {
            name = session.label
            renaming = true
          }
        }

        Section {
          Button("Close session", systemImage: "xmark.rectangle", role: .destructive) { closing = true }
        }
      }
      .alert("Rename session", isPresented: $renaming) {
        TextField("Name", text: $name)
        Button("Rename") {
          app.rexAct("Couldn't rename the session", session: session.id, .renameSession(name.trimmed))
        }
        Button("Cancel", role: .cancel) {}
      } message: {
        Text("Leave it empty for the name Rex gave it.")
      }
      .confirmationDialog("Close \(session.name)?", isPresented: $closing, titleVisibility: .visible) {
        Button("Close session", role: .destructive) {
          app.rexAct("Couldn't close the session", session: session.id, .closeSession)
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
  @State private var renaming = false
  @State private var name = ""

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          if let block = window.shown {
            Button("Open", systemImage: "arrow.up.forward.square") {
              app.path.append(.rexTerminal(session: session.id, block: block))
            }
          }

          Button("Rename", systemImage: "pencil") {
            name = window.label
            renaming = true
          }
        }

        Section {
          ForEach([RexCommand.splitRight, .splitDown], id: \.self) { split in
            Button(split == .splitRight ? "Split right" : "Split down", systemImage: split.symbol) {
              app.rexAct("Couldn't split the pane", session: session.id, block: window.shown, .command(split))
            }
          }
        }

        if window.panes.count == 1, let only = window.panes.first {
          Section { RexMoveItems(pane: RexPaneDrag(session: session.id, block: only.id), session: session) }
        }

        Section {
          Button("Close window", systemImage: RexCommand.close.symbol, role: .destructive) {
            app.rexAct("Couldn't close the window", session: session.id, .closeWindow(window.id))
          }
        }
      }
      .alert("Rename window", isPresented: $renaming) {
        TextField("Name", text: $name)
        Button("Rename") {
          app.rexAct("Couldn't rename the window", session: session.id, .renameWindow(window.id, label: name.trimmed))
        }
        Button("Cancel", role: .cancel) {}
      } message: {
        Text("Leave it empty for the name Rex gave it.")
      }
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

extension String {
  fileprivate var trimmed: String { trimmingCharacters(in: .whitespaces) }
}

private struct RexPaneMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let pane: RexSessions.Pane
  let session: RexSessions.Session

  func body(content: Content) -> some View {
    content
      .contextMenu {
        Section {
          Button("Open", systemImage: "arrow.up.forward.square") {
            app.path.append(.rexTerminal(session: session.id, block: pane.id))
          }
        }

        Section {
          ForEach([RexCommand.splitRight, .splitDown], id: \.self) { split in
            Button(split == .splitRight ? "Split right" : "Split down", systemImage: split.symbol) {
              app.rexAct("Couldn't split the pane", session: session.id, block: pane.id, .command(split))
            }
          }
        }

        Section { RexMoveItems(pane: RexPaneDrag(session: session.id, block: pane.id), session: session) }

        Section {
          Button("Close pane", systemImage: RexCommand.close.symbol, role: .destructive) {
            app.rexAct("Couldn't close the pane", session: session.id, block: pane.id, .command(.close))
          }
        }
      }
  }
}
