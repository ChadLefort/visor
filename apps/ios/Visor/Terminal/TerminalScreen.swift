import SwiftUI
import TerminalCore
import UIKit
import VisorKit

/// Where a terminal's program runs.
enum TerminalSource: Hashable {
  /// A login shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case shell(String)
  /// A pane in a Rex session, and the session's other panes, tabs and sessions to move to.
  case rex(session: String, block: String)
  #if DEBUG
    /// Canned output and a local echo, for screenshots of the drawing without a server.
    case sample
  #endif
}

/// A terminal filling the screen, with the keyboard row on the keyboard.
struct TerminalScreen: View {
  @Environment(AppModel.self) private var app
  let source: TerminalSource
  @State private var opened: Opened?
  @State private var failure: String?

  private enum Opened {
    case shell(TerminalSession, TerminalKeyboard, ShellConnection?)
    case rex(RexWorkspace)

    func start() {
      switch self {
      case .shell(let session, _, _): session.start()
      case .rex(let workspace): workspace.start()
      }
    }

    func stop() {
      switch self {
      case .shell(let session, let keyboard, _):
        session.stop()
        keyboard.release()
      case .rex(let workspace): workspace.stop()
      }
    }
  }

  /// A shell by its terminal id; a debug build's `sample` draws canned output instead.
  static func shell(_ id: String) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample) }
    #endif

    return TerminalScreen(source: .shell(id))
  }

  var body: some View {
    Group {
      switch opened {
      case .shell(let session, let keyboard, let shell):
        TerminalContent(
          session: session, keyboard: keyboard,
          chrome: ShellChrome(session: session, name: name, shell: shell, app: app))
      case .rex(let workspace):
        // A new pane is a new terminal, with its own canvas.
        TerminalContent(session: workspace.terminal, keyboard: workspace.keyboard, chrome: workspace)
          .id(workspace.block)
      case nil:
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
    // The keyboard bar takes the tab bar's place.
    .toolbar(.hidden, for: .tabBar)
    .task {
      if opened == nil {
        do {
          opened = try open()
        } catch {
          failure = String(describing: error)
          return
        }
      }

      // Coming back, as from a terminal an agent opened, picks the stream up again.
      opened?.start()
    }
    .onDisappear { opened?.stop() }
  }

  private var name: String {
    switch source {
    case .shell(let id): id == "home" ? "Home" : "Terminal"
    case .rex: "Rex"
    #if DEBUG
      case .sample: "Sample"
    #endif
    }
  }

  private func open() throws -> Opened? {
    let theme = ThemeStore.shared.theme

    #if DEBUG
      if case .sample = source {
        return .shell(try TerminalSession(transport: SampleTransport(), theme: theme), TerminalKeyboard(), nil)
      }
    #endif

    guard let client = app.client else {
      failure = "Not connected to Visor."

      return nil
    }

    switch source {
    case .shell(let id):
      let shell = ShellConnection(client: client, id: id)

      return .shell(try TerminalSession(transport: shell, theme: theme), TerminalKeyboard(), shell)
    case .rex(let session, let block):
      return .rex(try RexWorkspace(client: client, session: session, block: block))
    #if DEBUG
      case .sample: return nil
    #endif
    }
  }
}

private struct TerminalContent<Chrome: TerminalChrome>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var phase
  @Bindable var session: TerminalSession
  @Bindable var keyboard: TerminalKeyboard
  let chrome: Chrome
  @AppStorage(TerminalSettings.fontSize) private var fontSize = TerminalSettings.defaultFontSize
  @AppStorage(TerminalSettings.pad) private var showsPad = false

  var body: some View {
    // The canvas's own color fills the inset, so the grid doesn't touch the screen's edge.
    TerminalSurface(session: session, keyboard: keyboard, fontSize: $fontSize)
      .padding(.horizontal, 6)
      // What the chrome puts above the terminal sits there, not over it, even while the panel hides it,
      // so the grid keeps its size.
      .padding(.top, chrome.aboveRoom)
      // The bar floats over the terminal's foot, which stays the terminal's own colour under its glass,
      // and rides up with the keyboard. The colour runs on under the keyboard, whose rounded corners
      // show what's behind them.
      .padding(.bottom, TerminalBar.height - TerminalBar.overlap)
      .background { Color(uiColor: session.palette.background.uiColor).ignoresSafeArea() }
      .overlay(alignment: .bottom) {
        VStack(spacing: 8) {
          if keyboard.panelOpen {
            TerminalSnippetsPanel(session: session, keyboard: keyboard, chrome: chrome)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          }

          if keyboard.composing {
            TerminalComposer(session: session, keyboard: keyboard)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          } else {
            TerminalBar(session: session, keyboard: keyboard)
          }
        }
      }
      .overlay {
        if showsPad { TerminalNavPad(keyboard: keyboard).transition(.scale.combined(with: .opacity)) }
      }
      .animation(.snappy, value: keyboard.panelOpen)
      .animation(.snappy, value: keyboard.composing)
      .animation(.snappy, value: showsPad)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) { chrome.heading }
        ToolbarItem(placement: .topBarTrailing) { menu }
      }
      .overlay(alignment: .top) {
        VStack(spacing: 8) {
          if !keyboard.panelOpen { chrome.above }

          status
        }
        .padding(.top, 6)
      }
      .sheet(isPresented: $keyboard.editingSnippets) { SnippetsSheet() }
      .onChange(of: session.status) { _, status in
        if status == .ended { chrome.terminalEnded() }
      }
      .onChange(of: ThemeStore.shared.theme) { _, theme in session.apply(theme) }
      .onChange(of: app.wakes) {
        if session.status == .reconnecting { session.reconnect() }
      }
      .onChange(of: phase) { _, phase in
        if phase == .background, chrome.pausesInBackground { session.pause() }
      }
  }

  private var menu: some View {
    Menu("Terminal", systemImage: "ellipsis") {
      Button("Larger text", systemImage: "textformat.size.larger") {
        fontSize = min(fontSize + 1, TerminalSettings.fontSizes.upperBound)
      }
      Button("Smaller text", systemImage: "textformat.size.smaller") {
        fontSize = max(fontSize - 1, TerminalSettings.fontSizes.lowerBound)
      }
      Button("Snippets", systemImage: "text.badge.plus") { keyboard.editingSnippets = true }
      Button(session.selecting ? "Stop selecting" : "Select text", systemImage: "selection.pin.in.out") {
        session.selecting.toggle()

        if !session.selecting { session.terminal.clearSelection() }

        session.canvas?.setNeedsDisplay()
      }

      chrome.actions
    }
  }

  @ViewBuilder
  private var status: some View {
    let text: String? =
      switch session.status {
      case .connecting: "Connecting"
      case .reconnecting:
        app.connectivity.offline ? VisorError.offline.message : session.dropped ?? "Reconnecting"
      case .ended: chrome.ended
      case .failed(let message): message
      case .live: session.problem ?? chrome.note
      }

    if let text {
      Label(text, systemImage: session.status == .ended ? "power" : "antenna.radiowaves.left.and.right")
        .font(.footnote.weight(.medium))
        .foregroundStyle(Palette.text)
        .multilineTextAlignment(.center)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .glassEffect(Palette.glass, in: .capsule)
        .padding(.top, 8)
    }
  }
}

private struct TerminalSurface: UIViewRepresentable {
  let session: TerminalSession
  let keyboard: TerminalKeyboard
  @Binding var fontSize: Double

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()
    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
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
    canvas.selectionColor = session.selection
  }
}
