import SwiftUI
import TerminalCore
import UIKit
import VisorKit

/// A terminal filling the screen, with the keyboard row on the keyboard.
struct TerminalScreen: View {
  @Environment(AppModel.self) private var app
  let source: TerminalSource
  @State private var host: TerminalHost?
  @State private var failure: String?

  /// A shell by its terminal id; a debug build's `sample` draws canned output instead.
  static func shell(_ id: String) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample) }
    #endif

    return TerminalScreen(source: .shell(id))
  }

  var body: some View {
    Group {
      if let host {
        // A pane moved to is a new terminal, with its own canvas.
        TerminalContent(host: host).id(ObjectIdentifier(host.session))
      } else {
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
    // The keyboard bar takes the tab bar's place.
    .toolbar(.hidden, for: .tabBar)
    .task {
      if host == nil {
        do {
          host = try TerminalHost(source, client: app.client, rex: app.rex, theme: ThemeStore.shared.theme)
        } catch {
          failure = error.localizedDescription
          return
        }
      }

      // Coming back, as from a terminal an agent opened, picks the stream up again.
      host?.start()
    }
    .onDisappear { host?.stop() }
    .onChange(of: ThemeStore.shared.theme) { _, theme in host?.apply(theme) }
  }
}

private struct TerminalContent: View {
  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var phase
  let host: TerminalHost
  @AppStorage(TerminalSettings.fontSize) private var fontSize = TerminalSettings.defaultFontSize
  @AppStorage(TerminalSettings.pad) private var showsPad = false
  @AppStorage(TerminalSettings.panes) private var showsPanes = true
  /// The key bar's height as laid out, which the terminal's rows end above.
  @State private var barHeight: CGFloat = 0

  var body: some View {
    @Bindable var keyboard = host.keyboard
    let session = host.session

    TerminalSurface(host: host, fontSize: $fontSize)
      .padding(.horizontal, 6)
      // The bar floats at the terminal's foot, over the terminal's own colour, and rides up with the
      // keyboard. The colour runs on under the keyboard, whose rounded corners show what's behind them.
      .padding(.bottom, barHeight)
      .background { Color(uiColor: session.palette.background.uiColor).ignoresSafeArea() }
      .overlay(alignment: .bottom) {
        VStack(spacing: 8) {
          if keyboard.panelOpen {
            TerminalSnippetsPanel(host: host)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          }

          if keyboard.composing {
            TerminalComposer(host: host)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          } else {
            TerminalBar(host: host, showsPad: $showsPad, showsPanes: $showsPanes)
              .onGeometryChange(for: CGFloat.self) {
                $0.size.height
              } action: {
                barHeight = $0
              }
          }
        }
      }
      .overlay {
        if showsPad {
          TerminalNavPad(host: host, showsPad: $showsPad).transition(.scale.combined(with: .opacity))
        }
      }
      .animation(.snappy, value: keyboard.panelOpen)
      .animation(.snappy, value: keyboard.composing)
      .animation(.snappy, value: showsPad)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) { heading }
        if case .rex(let workspace) = host.place {
          ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu(workspace: workspace) }
        }
        ToolbarItem(placement: .topBarTrailing) { menu }
      }
      .overlay(alignment: .top) {
        VStack(spacing: 8) {
          if showsPanes, case .rex(let workspace) = host.place {
            RexPaneSwitcher(workspace: workspace, shown: $showsPanes)
          }

          status
        }
        .padding(.top, 6)
      }
      .sheet(isPresented: $keyboard.editingSnippets) { SnippetsSheet() }
      .dictationFailureAlert(keyboard.dictation)
      .onChange(of: session.status) { _, status in
        if status == .ended { host.programEnded() }
      }
      .onChange(of: app.wakes) {
        if session.status == .reconnecting { session.reconnect() }
      }
      .onChange(of: phase) { _, phase in
        if phase == .background { host.background() }
      }
  }

  @ViewBuilder
  private var heading: some View {
    switch host.place {
    case .shell(_, let name): ShellTitle(session: host.session, name: name)
    case .rex(let workspace): RexTitle(workspace: workspace)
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
      Button("Snippets", systemImage: "text.badge.plus") { host.keyboard.editingSnippets = true }
      Button(host.session.selecting ? "Stop selecting" : "Select text", systemImage: "selection.pin.in.out") {
        host.session.selecting.toggle()
      }

      switch host.place {
      case .shell(let shell?, _):
        Button("Reconnect", systemImage: "arrow.clockwise") { host.session.reconnect() }
        Button("End shell", systemImage: "power", role: .destructive) { host.end(shell) }
      case .shell(nil, _): EmptyView()
      case .rex(let workspace):
        Button("All sessions", systemImage: "square.grid.2x2") { workspace.switching = true }
        Button("Reconnect", systemImage: "arrow.clockwise") { host.session.reconnect() }
      }
    }
  }

  @ViewBuilder
  private var status: some View {
    let session = host.session
    let text: String? =
      switch session.status {
      case .connecting: "Connecting"
      case .reconnecting:
        app.connectivity.offline ? VisorError.offline.message : session.dropped ?? "Reconnecting"
      case .ended: host.ended
      case .failed(let message): message
      case .live: session.problem ?? host.note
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

/// A Visor shell's title: what the shell calls itself, and its folder.
private struct ShellTitle: View {
  let session: TerminalSession
  let name: String

  var body: some View {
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
}

private struct TerminalSurface: UIViewRepresentable {
  let host: TerminalHost
  @Binding var fontSize: Double

  func makeUIView(context: Context) -> TerminalCanvas {
    let session = host.session
    let keyboard = host.keyboard
    let canvas = TerminalCanvas()

    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
    canvas.send = { [weak session] in session?.send($0) }
    canvas.onResize = { [weak session] in session?.resized(columns: $0, rows: $1) }
    canvas.takeModifiers = { [weak keyboard] in keyboard?.takeModifiers() ?? [] }
    canvas.onFontSize = { size in fontSize = Double(size) }
    canvas.fixedGrid = session.transport.mirrored
    canvas.focusesOnAppear = !keyboard.panelOpen
    canvas.onKeyboard = { [weak keyboard] in keyboard?.keyboardShown = $0 }
    session.canvas = canvas

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selecting = host.session.selecting
    canvas.selectionColor = host.session.selection
  }
}
