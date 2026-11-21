import SwiftUI
import TerminalCore
import UIKit
import VisorKit

extension TerminalScreen {
  /// A shell by its terminal id; a debug build's `sample` draws canned output instead.
  static func shell(_ id: String) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample, name: "Sample") }
    #endif

    return TerminalScreen(source: .shell(id), name: id == "home" ? "Home" : "Terminal")
  }

  static func rex(session: String, block: String, label: String) -> TerminalScreen {
    TerminalScreen(source: .rex(session: session, block: block), name: label)
  }
}

/// A terminal filling the screen, with the keyboard row on the keyboard.
struct TerminalScreen: View {
  @Environment(AppModel.self) private var app
  let source: TerminalSource
  let name: String
  @State private var session: TerminalSession?
  @State private var failure: String?

  var body: some View {
    Group {
      if let session {
        TerminalContent(session: session, name: name)
      } else {
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
    .task {
      guard session == nil else { return }

      do {
        let session = try TerminalSession(source: source)

        session.apply(ThemeStore.shared.theme)
        session.start(app)
        self.session = session
      } catch {
        failure = String(describing: error)
      }
    }
    .onDisappear { session?.stop() }
  }
}

private struct TerminalContent: View {
  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var phase
  @Bindable var session: TerminalSession
  let name: String
  @AppStorage("terminalFontSize") private var fontSize = 13.0
  @AppStorage("terminalPad") private var showsPad = false

  var body: some View {
    // The canvas's own color fills the inset, so the grid doesn't touch the screen's edge.
    TerminalSurface(session: session, fontSize: $fontSize)
      .padding(.horizontal, 6)
      .background(Color(uiColor: session.background.uiColor))
      // With the keyboard down the bar sits at the foot of the screen; up, it rides on the keyboard.
      .safeAreaInset(edge: .bottom, spacing: 0) {
        if !session.keyboardShown { TerminalBar(session: session) }
      }
      .overlay(alignment: .bottom) {
        if session.panelOpen {
          TerminalSnippetsPanel(session: session)
            .padding(.bottom, session.keyboardShown ? 8 : TerminalBar.height + 4)
            .transition(.move(edge: .bottom).combined(with: .opacity))
        }
      }
      .overlay {
        if showsPad { TerminalNavPad(session: session).transition(.scale.combined(with: .opacity)) }
      }
      .animation(.snappy, value: session.panelOpen)
      .animation(.snappy, value: showsPad)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) {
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
        ToolbarItem(placement: .topBarTrailing) { menu }
      }
      .overlay(alignment: .top) { status }
      .sheet(isPresented: $session.editingSnippets) { SnippetsSheet() }
      .onChange(of: ThemeStore.shared.theme) { _, theme in session.apply(theme) }
      .onChange(of: phase) { _, phase in
        if phase == .active, session.status == .reconnecting { session.reconnect(app) }
      }
  }

  private var menu: some View {
    Menu("Terminal", systemImage: "ellipsis") {
      Button("Larger text", systemImage: "textformat.size.larger") { fontSize = min(fontSize + 1, 24) }
      Button("Smaller text", systemImage: "textformat.size.smaller") { fontSize = max(fontSize - 1, 9) }
      Button("Snippets", systemImage: "text.badge.plus") { session.editingSnippets = true }
      Button(session.selecting ? "Stop selecting" : "Select text", systemImage: "selection.pin.in.out") {
        session.selecting.toggle()

        if !session.selecting { session.terminal.clearSelection() }

        session.redraw()
      }

      if case .shell = session.source {
        Button("Reconnect", systemImage: "arrow.clockwise") { session.reconnect(app) }
        Button("End shell", systemImage: "power", role: .destructive) { session.end(app) }
      }
    }
  }

  @ViewBuilder
  private var status: some View {
    let text: String? =
      switch session.status {
      case .connecting: "Connecting"
      case .reconnecting: "Reconnecting"
      case .ended: "The shell ended"
      case .failed(let message): message
      case .live: nil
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

/// The canvas in SwiftUI, with the keyboard row as its keyboard's accessory.
private struct TerminalSurface: UIViewRepresentable {
  let session: TerminalSession
  @Binding var fontSize: Double

  final class Coordinator {
    var row: UIHostingController<TerminalBar>?
  }

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()
    let row = UIHostingController(rootView: TerminalBar(session: session))

    // The keyboard sizes its accessory from a fixed frame. The row's scroll views have no height of
    // their own, and the hosting view would add the window's safe areas to it.
    let accessory = UIView(frame: CGRect(x: 0, y: 0, width: 400, height: TerminalBar.height))

    row.safeAreaRegions = []
    row.view.backgroundColor = .clear
    row.view.frame = accessory.bounds
    row.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    accessory.addSubview(row.view)
    context.coordinator.row = row
    canvas.setAccessory(accessory)
    canvas.fontSize = fontSize
    canvas.selectionColor = TerminalPalette.selection(ThemeStore.shared.theme)
    canvas.send = { [weak session] in session?.send($0) }
    canvas.onResize = { [weak session] in session?.resized(columns: $0, rows: $1) }
    canvas.takeModifiers = { [weak session] in session?.takeModifiers() ?? [] }
    canvas.onFontSize = { size in fontSize = Double(size) }
    canvas.fixedGrid = session.fixedGrid
    canvas.terminal = session.terminal
    session.terminalReplaced = { [weak canvas] in canvas?.terminal = $0 }
    session.redraw = { [weak canvas] in canvas?.setNeedsDisplay() }
    session.hideKeyboard = { [weak canvas] in _ = canvas?.resignFirstResponder() }
    session.showKeyboard = { [weak canvas] in _ = canvas?.becomeFirstResponder() }
    session.pressKey = { [weak canvas] in canvas?.press($0, modifiers: $1) }
    canvas.onKeyboard = { [weak session] in session?.keyboardShown = $0 }

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selecting = session.selecting
    canvas.selectionColor = TerminalPalette.selection(ThemeStore.shared.theme)
  }
}
