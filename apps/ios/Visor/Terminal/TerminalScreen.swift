import SwiftUI
import TerminalCore
import UIKit
import VisorKit

struct TerminalScreen: View {
  @Environment(AppModel.self) private var app
  let source: TerminalSource
  @State private var host: TerminalHost?
  @State private var failure: String?

  static func shell(_ id: String) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample) }
    #endif

    return TerminalScreen(source: .shell(id))
  }

  var body: some View {
    Group {
      if let host {
        TerminalContent(host: host)
      } else {
        ContentUnavailableView(
          "The terminal didn't start", systemImage: "apple.terminal", description: Text(failure ?? ""))
      }
    }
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
  @AppStorage(TerminalSettings.openAgentsInChat) private var openAgentsInChat = TerminalSettings.defaultOpenAgentsInChat
  @State private var barHeight: CGFloat = 0
  @State private var showingChat = false
  @FocusState private var composerFocused: Bool

  var body: some View {
    @Bindable var keyboard = host.keyboard
    let session = host.session
    let choosing = workspace?.switching ?? false
    let currentPane = workspace?.current?.pane
    let currentPaneKey = workspace.map { "\($0.session):\($0.block)" } ?? ""
    let chatAvailable = currentPane?.chatHarness != nil
    let chatOpen = showingChat && chatAvailable && !choosing
    let footShown = !chatOpen && (keyboard.keyboardShown || composerFocused || keyboard.panelOpen || keyboard.listening)

    // A pane moved to is a new terminal, with its own canvas; keeping the id on the surface leaves
    // the quick menu and its tasks intact when a closed pane retargets the terminal behind it.
    TerminalSurface(
      host: host, fontSize: $fontSize, composing: keyboard.composing, suppressed: chatOpen, focus: $composerFocused
    )
    .id(ObjectIdentifier(session))
    .padding(.horizontal, 6)
    // The bar or the composer floats at the terminal's foot, over the terminal's own colour, and rides
    // up with the keyboard. The colour runs on under the keyboard, whose rounded corners show what's
    // behind them.
    .padding(.bottom, footShown ? barHeight : 0)
    .background { Color(uiColor: session.palette.background.uiColor).ignoresSafeArea() }
    .overlay(alignment: .bottom) {
      if !chatOpen {
        VStack(spacing: 8) {
          if keyboard.panelOpen {
            TerminalSnippetsPanel(host: host)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          }

          Group {
            if keyboard.composing {
              TerminalComposer(host: host, focused: $composerFocused)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            } else {
              TerminalBar(host: host, showsPad: $showsPad)
            }
          }
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height
          } action: {
            barHeight = $0
          }
          // Hidden rather than removed, so a draft and its attachments wait for the next focus.
          .opacity(footShown ? 1 : 0)
          .allowsHitTesting(footShown)
          .accessibilityHidden(!footShown)
        }
      }
    }
    .overlay {
      if showsPad && !chatOpen {
        TerminalNavPad(host: host, showsPad: $showsPad).transition(.scale.combined(with: .opacity))
      }
    }
    .overlay {
      if let workspace, let pane = currentPane, chatOpen {
        TerminalChatView(host: host, workspace: workspace, pane: pane) {
          showingChat = false
        }
        .transition(.asymmetric(insertion: .identity, removal: .opacity))
      }
    }
    .overlay {
      if let workspace, choosing {
        // Opaque at once, so the terminal never shows through the cards as they come in.
        RexQuickSelect(workspace: workspace).transition(.asymmetric(insertion: .identity, removal: .opacity))
      }
    }
    .animation(.snappy, value: choosing)
    .animation(.snappy, value: chatOpen)
    .onChange(of: choosing) { _, now in
      if now {
        showingChat = false
        composerFocused = false
        host.hideKeyboard()
      } else if openAgentsInChat && chatAvailable {
        showingChat = true
      }
    }
    .onChange(of: showingChat) { _, open in
      guard open else { return }

      composerFocused = false
      host.hideKeyboard()
    }
    .onAppear {
      if openAgentsInChat && chatAvailable && !choosing { showingChat = true }
    }
    .onChange(of: currentPaneKey) { _, _ in
      if openAgentsInChat && chatAvailable && !choosing { showingChat = true }
    }
    .onChange(of: chatAvailable) { _, available in
      if !available {
        showingChat = false
      } else if openAgentsInChat && !choosing {
        showingChat = true
      }
    }
    // Newly spawned agent panes start as a shell before exec'ing the CLI; re-check Rex briefly
    // (and whenever the terminal title changes) so the harness icon and Chat View appear at once.
    .task(id: "\(currentPaneKey):\(chatAvailable):\(session.title)") {
      guard let workspace, !chatAvailable else { return }

      for delay in [400, 800, 1_500, 2_500, 4_000] {
        try? await Task.sleep(for: .milliseconds(delay))

        guard !Task.isCancelled else { return }

        await workspace.load()

        if workspace.current?.pane.chatHarness != nil { return }
      }
    }
    .animation(.snappy, value: keyboard.panelOpen)
    .animation(.snappy, value: keyboard.composing)
    .animation(.snappy, value: footShown)
    .animation(.snappy, value: showsPad)
    .onChange(of: keyboard.panelOpen) { _, open in
      if !open && !keyboard.composing && !chatOpen { host.showKeyboard() }
    }
    .navigationBarTitleDisplayMode(.inline)
    // The bar's buttons are glass of their own; its background flashed in as they changed.
    .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
    .navigationBarBackButtonHidden(choosing)
    .toolbar {
      if let workspace, choosing {
        ToolbarItem(placement: .topBarLeading) {
          Button("Close the tabs", systemImage: "xmark") { workspace.switching = false }
        }
      }
      ToolbarItem(placement: .principal) { heading }
      if let pane = currentPane, !choosing, pane.chatHarness != nil {
        ToolbarItem(placement: .topBarTrailing) {
          Button {
            showingChat.toggle()
          } label: {
            if chatOpen {
              Image(systemName: "apple.terminal")
            } else {
              RexProgramMark(program: pane.program, size: 18)
            }
          }
          .accessibilityLabel(chatOpen ? "Return to terminal" : "Open \(pane.program ?? "agent") chat view")
        }
      }
      if case .rex(let workspace) = host.place {
        ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu(workspace: workspace) }
      }
      ToolbarItem(placement: .topBarTrailing) { menu }
    }
    .overlay(alignment: .top) {
      if !chatOpen { status.padding(.top, 6) }
    }
    .sheet(isPresented: $keyboard.editingSnippets) { SnippetsSheet() }
    .dictationFailureAlert(keyboard.dictation)
    .onChange(of: session.status) { _, status in
      if status == .ended { host.programEnded() }
    }
    .onChange(of: app.wakes) {
      if session.status == .reconnecting { session.reconnect() }
    }
    .task(id: currentPaneKey) {
      guard let workspace, !currentPaneKey.isEmpty else { return }

      let key = RexConnection.paneKey(session: workspace.session, block: workspace.block)
      var every: Duration = .seconds(20)

      while !Task.isCancelled {
        every = await Presence.report(key, on: app.client) ?? every
        try? await Task.sleep(for: every)
      }
    }
    .onDisappear {
      if workspace != nil { Presence.show(nil, on: app.client) }
    }
    .onChange(of: phase) { _, phase in
      if phase == .background { host.background() }
    }
  }

  private var workspace: RexWorkspace? {
    if case .rex(let workspace) = host.place { workspace } else { nil }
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

      switch host.place {
      case .shell(let shell?, _):
        Button("Reconnect", systemImage: "arrow.clockwise") { host.session.reconnect() }
        Button("End shell", systemImage: "power", role: .destructive) { host.end(shell) }
      case .shell(nil, _): EmptyView()
      case .rex:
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
  let composing: Bool
  let suppressed: Bool
  var focus: FocusState<Bool>.Binding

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
    let choosing = if case .rex(let workspace) = host.place { workspace.switching } else { false }

    canvas.fixedGrid = session.transport.mirrored
    canvas.focusesOnAppear = !keyboard.panelOpen && !choosing && !suppressed
    canvas.onKeyboard = { [weak keyboard] in keyboard?.keyboardShown = $0 }
    session.canvas = canvas

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selectionColor = host.session.selection
    let choosing = if case .rex(let workspace) = host.place { workspace.switching } else { false }

    canvas.focusesOnAppear = !host.keyboard.panelOpen && !choosing && !suppressed
    canvas.onTap = composing && !suppressed ? { focus.wrappedValue = true } : nil
  }
}
