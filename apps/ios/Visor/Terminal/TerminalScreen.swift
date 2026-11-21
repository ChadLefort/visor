import SwiftUI
import TerminalCore
import UIKit
import VisorKit

/// Where a terminal's program runs.
enum TerminalSource: Hashable {
  /// A login shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case shell(String)
  #if DEBUG
    /// Canned output and a local echo, for screenshots of the drawing without a server.
    case sample
  #endif
}

extension TerminalScreen {
  /// A shell by its terminal id; a debug build's `sample` draws canned output instead.
  static func shell(_ id: String) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample, name: "Sample") }
    #endif

    return TerminalScreen(source: .shell(id), name: id == "home" ? "Home" : "Terminal")
  }
}

/// A Rex terminal, moving between the session's panes, tabs and sessions as Rex does.
struct RexTerminalScreen: View {
  @Environment(AppModel.self) private var app
  let session: String
  let block: String
  @State private var workspace: RexWorkspace?
  @State private var failure: String?

  var body: some View {
    Group {
      if let workspace {
        // A new pane is a new terminal, with its own canvas.
        TerminalContent(session: workspace.terminal, keyboard: workspace.keyboard, name: "Rex", rex: workspace)
          .id(workspace.block)
      } else {
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
    .task {
      guard workspace == nil else { return }

      guard let client = app.client else {
        failure = "Not connected to Visor."
        return
      }

      do {
        let workspace = try RexWorkspace(client: client, session: session, block: block)

        workspace.start()
        self.workspace = workspace

        #if DEBUG
          // Screenshots open Rex's panel or switcher without tapping: `-VisorShow rex-panel`.
          switch UserDefaults.standard.string(forKey: "VisorShow") {
          case "rex-panel":
            UserDefaults.standard.set(TerminalSnippet.Group.rex.rawValue, forKey: "terminalSnippetGroup")
            workspace.keyboard.panelOpen = true
          case "rex-switcher": workspace.switching = true
          case "agents-panel":
            UserDefaults.standard.set(TerminalSnippet.Group.agents.rawValue, forKey: "terminalSnippetGroup")
            workspace.keyboard.panelOpen = true
          default: break
          }
        #endif
      } catch {
        failure = String(describing: error)
      }
    }
    .onDisappear { workspace?.stop() }
  }
}

/// A terminal filling the screen, with the keyboard row on the keyboard.
struct TerminalScreen: View {
  @Environment(AppModel.self) private var app
  let source: TerminalSource
  let name: String
  @State private var session: TerminalSession?
  @State private var keyboard = TerminalKeyboard()
  @State private var failure: String?

  var body: some View {
    Group {
      if let session {
        TerminalContent(session: session, keyboard: keyboard, name: name)
      } else {
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
    .task {
      guard session == nil else { return }

      do {
        let session = try TerminalSession(transport: transport(), theme: ThemeStore.shared.theme)

        session.start()
        self.session = session
      } catch {
        failure = String(describing: error)
      }
    }
    .onDisappear {
      session?.stop()
      keyboard.release()
    }
  }

  private func transport() throws -> any TerminalTransport {
    switch source {
    case .shell(let id):
      guard let client = app.client else { throw VisorError(status: 401, message: "Not connected to Visor.") }

      return ShellConnection(client: client, id: id)
    #if DEBUG
      case .sample: return SampleTransport()
    #endif
    }
  }
}

private struct TerminalContent: View {
  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var phase
  @Bindable var session: TerminalSession
  @Bindable var keyboard: TerminalKeyboard
  let name: String
  var rex: RexWorkspace?
  @AppStorage("terminalFontSize") private var fontSize = 13.0
  @AppStorage("terminalPad") private var showsPad = false

  var body: some View {
    // The canvas's own color fills the inset, so the grid doesn't touch the screen's edge.
    TerminalSurface(session: session, keyboard: keyboard, fontSize: $fontSize)
      .padding(.horizontal, 6)
      // A tab with more than one pane keeps its strip of panes above the terminal, not over it.
      .padding(.top, (rex?.current?.window.panes.count ?? 0) > 1 ? 48 : 0)
      // The bar floats over the terminal's foot, which stays the terminal's own colour under its glass,
      // and rides up with the keyboard.
      .padding(.bottom, TerminalBar.height - 14)
      .background(Color(uiColor: session.palette.background.uiColor))
      .overlay(alignment: .bottom) {
        VStack(spacing: 8) {
          if keyboard.panelOpen {
            TerminalSnippetsPanel(session: session, keyboard: keyboard, rex: rex).transition(
              .move(edge: .bottom).combined(with: .opacity))
          }

          TerminalBar(session: session, keyboard: keyboard)
        }
      }
      .overlay {
        if showsPad { TerminalNavPad(keyboard: keyboard).transition(.scale.combined(with: .opacity)) }
      }
      .animation(.snappy, value: keyboard.panelOpen)
      .animation(.snappy, value: showsPad)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) {
          if let rex { RexTitle(workspace: rex) } else { plainTitle }
        }
        ToolbarItem(placement: .topBarTrailing) { menu }
      }
      .overlay(alignment: .top) {
        VStack(spacing: 8) {
          if let rex, !keyboard.panelOpen { RexPaneStrip(workspace: rex) }

          status
        }
        .padding(.top, 6)
      }
      .sheet(isPresented: $keyboard.editingSnippets) { SnippetsSheet() }
      .sheet(isPresented: Binding(get: { rex?.switching ?? false }, set: { rex?.switching = $0 })) {
        if let rex { RexSwitcherSheet(workspace: rex) }
      }
      .onChange(of: session.status) { _, status in
        if status == .ended { rex?.paneEnded() }
      }
      .onChange(of: ThemeStore.shared.theme) { _, theme in session.apply(theme) }
      .onChange(of: phase) { _, phase in
        if phase == .active, session.status == .reconnecting { session.reconnect() }
        // A Rex pane goes back to the Mac's size while the phone's away.
        if phase == .background, rex != nil { session.pause() }
      }
  }

  private var plainTitle: some View {
    VStack(spacing: 1) {
      Text(session.title.isEmpty ? name : session.title)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      if let folder = session.folder {
        Text(folder).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.head)
      }
    }
  }

  private var menu: some View {
    Menu("Terminal", systemImage: "ellipsis") {
      Button("Larger text", systemImage: "textformat.size.larger") { fontSize = min(fontSize + 1, 24) }
      Button("Smaller text", systemImage: "textformat.size.smaller") { fontSize = max(fontSize - 1, 9) }
      Button("Snippets", systemImage: "text.badge.plus") { keyboard.editingSnippets = true }
      Button(session.selecting ? "Stop selecting" : "Select text", systemImage: "selection.pin.in.out") {
        session.selecting.toggle()

        if !session.selecting { session.terminal.clearSelection() }

        session.canvas?.setNeedsDisplay()
      }

      if let rex {
        Button("All sessions", systemImage: "square.grid.2x2") { rex.switching = true }
        Button("Reconnect", systemImage: "arrow.clockwise") { session.reconnect() }
      }

      if let shell = session.transport as? ShellConnection {
        Button("Reconnect", systemImage: "arrow.clockwise") { session.reconnect() }
        Button("End shell", systemImage: "power", role: .destructive) {
          Task {
            do {
              try await shell.close()
            } catch {
              session.problem = "The shell didn't end: \(error.localizedDescription)"
            }
          }
        }
      }
    }
  }

  @ViewBuilder
  private var status: some View {
    let text: String? =
      switch session.status {
      case .connecting: "Connecting"
      case .reconnecting: "Reconnecting"
      case .ended: rex == nil ? "The shell ended" : "The pane closed"
      case .failed(let message): message
      case .live: session.problem ?? rex?.failure
      }

    if let text {
      Label(text, systemImage: session.status == .ended ? "power" : "antenna.radiowaves.left.and.right")
        .font(.footnote.weight(.medium))
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .glassEffect(Palette.glass, in: .capsule)
        .padding(.top, 8)
    }
  }
}

/// The canvas in SwiftUI.
private struct TerminalSurface: UIViewRepresentable {
  let session: TerminalSession
  let keyboard: TerminalKeyboard
  @Binding var fontSize: Double

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()
    canvas.fontSize = fontSize
    canvas.selectionColor = TerminalPalette.selection(ThemeStore.shared.theme)
    canvas.send = { [weak session] in session?.send($0) }
    canvas.onResize = { [weak session] in session?.resized(columns: $0, rows: $1) }
    canvas.takeModifiers = { [weak keyboard] in keyboard?.takeModifiers() ?? [] }
    canvas.onFontSize = { size in fontSize = Double(size) }
    canvas.fixedGrid = session.transport.mirrored
    // A pane that opens under the snippets panel leaves the keyboard down, as the panel left it.
    canvas.focusesOnAppear = !keyboard.panelOpen
    canvas.onKeyboard = { [weak keyboard] in keyboard?.keyboardShown = $0 }
    session.canvas = canvas
    keyboard.canvas = canvas

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selecting = session.selecting
    canvas.selectionColor = TerminalPalette.selection(ThemeStore.shared.theme)
  }
}
