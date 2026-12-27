import OSLog
import SwiftUI
import TerminalCore
import UIKit
import VisorKit

struct TerminalScreen: View {
  fileprivate static let log = Log.terminal

  @Environment(AppModel.self) private var app
  let source: TerminalSource
  @State private var host: TerminalHost?
  @State private var failure: String?

  static func shell(_ id: String, on member: LinkMember?) -> TerminalScreen {
    #if DEBUG
      if id == "sample" { return TerminalScreen(source: .sample) }
    #endif

    return TerminalScreen(source: .shell(id, on: member))
  }

  var body: some View {
    Group {
      if let host {
        TerminalContent(host: host).comesBack(on: host.route, openedWith: opened)
      } else if let failure {
        ContentUnavailableView("The terminal didn't start", systemImage: "apple.terminal", description: Text(failure))
      } else {
        LoadingRing()
      }
    }
    .task {
      if host == nil {
        do {
          let member = source.member
          let client = try await app.paneClient(member)

          Self.log.notice(
            "Opening \(source.logLabel, privacy: .public) on \(client.server.origin.absoluteString, privacy: .public) (target: \(member?.name ?? "shown", privacy: .public), viewing: \(app.viewing?.name ?? "home", privacy: .public))"
          )
          try Task.checkCancellation()
          host = try TerminalHost(source, client: client, rex: app.rexList(for: member), theme: ThemeStore.shared.theme)
        } catch is CancellationError {
          return
        } catch {
          Self.log.error(
            "Terminal failed to start for \(source.logLabel, privacy: .public) on \(source.member?.name ?? "shown", privacy: .public): \(String(describing: error), privacy: .public)"
          )
          failure = source.member.map { LinkedGroup.problem(error, instance: $0) } ?? error.localizedDescription
          return
        }
      }

      host?.start()
    }
    .onDisappear { host?.stop() }
    .onChange(of: ThemeStore.shared.theme) { _, theme in host?.apply(theme) }
  }

  private var opened: Route? {
    guard case .rex(let session, let block, let member) = source else { return nil }

    return .rexTerminal(session: session, block: block, on: member)
  }
}

private struct TerminalContent: View {
  private static let behindBar: CGFloat = 160

  @Environment(AppModel.self) private var app
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paneCue) private var paneCue
  @Environment(\.paneShown) private var paneShown
  let host: TerminalHost
  @AppStorage(TerminalSettings.fontSize) private var fontSize = TerminalSettings.defaultFontSize
  @AppStorage(TerminalSettings.pad) private var showsPad = false
  @AppStorage(TerminalSettings.openAgentsInChat) private var openAgentsInChat = TerminalSettings.defaultOpenAgentsInChat
  @State private var barHeight: CGFloat = 0
  @State private var showingChat = false
  @State private var closing = false
  // Kept with the terminal rather than the chat, so what the chat has loaded outlives it closing.
  @State private var chat = TerminalChatModel()
  @FocusState private var composerFocused: Bool

  var body: some View {
    @Bindable var keyboard = host.keyboard
    let session = host.session
    let ended = session.status == .ended
    let choosing = workspace?.switching ?? false
    let currentPane = workspace?.current?.pane
    let currentPaneKey = workspace.map { "\($0.session):\($0.block)" } ?? ""
    let chatAvailable = currentPane?.chatHarness != nil
    let chatKept = showingChat && chatAvailable
    let chatOpen = chatKept && !choosing
    let footShown =
      !chatOpen && !ended && (keyboard.keyboardShown || composerFocused || keyboard.panelOpen || keyboard.listening)

    // A pane moved to is a new terminal, with its own canvas; keeping the id on the surface leaves
    // the quick menu and its tasks intact when a closed pane retargets the terminal behind it.
    TerminalSurface(
      host: host, fontSize: $fontSize, composing: keyboard.composing, suppressed: chatOpen, ended: ended,
      alone: paneCue == nil && paneShown, resizing: app.panes.dragging, focus: $composerFocused
    )
    .id(ObjectIdentifier(session))
    .padding(.horizontal, 6)
    // The bar or the composer floats at the terminal's foot, over the terminal's own colour, and rides
    // up with the keyboard. The colour runs on under the keyboard, whose rounded corners show what's
    // behind them.
    .padding(.bottom, footShown ? barHeight : 0)
    // oxlint-disable-next-line visor/comments -- SwiftUI's soft scroll edge doesn't reach the terminal's own Metal canvas
    // The terminal draws its own canvas, which SwiftUI's soft scroll edge doesn't reach, so its rows would stop in a
    // hard line under the bar; they fade there instead, as every other screen's do.
    .overlay(alignment: .top) {
      let background = Color(uiColor: session.palette.background.platformColor)

      LinearGradient(colors: [background, background.opacity(0)], startPoint: .top, endPoint: .bottom)
        .frame(height: 20)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
    // oxlint-disable-next-line visor/comments -- in a pane mostly under another's keyboard, ignoresSafeArea stops at the bar
    .background {
      Color(uiColor: session.palette.background.platformColor).padding(.top, -Self.behindBar).ignoresSafeArea()
    }
    .paneBackdrop(Color(uiColor: session.palette.background.platformColor))
    .overlay(alignment: .bottom) {
      if !chatOpen {
        VStack(spacing: 8) {
          if keyboard.panelOpen && !ended {
            TerminalSnippetsPanel(host: host)
              .transition(.move(edge: .bottom).combined(with: .opacity))
          }

          Group {
            if keyboard.composing {
              TerminalComposer(host: host, harness: currentPane?.chatHarness, focused: $composerFocused)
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
      if showsPad && !chatOpen && !ended {
        TerminalNavPad(host: host, showsPad: $showsPad).transition(.scale.combined(with: .opacity))
      }
    }
    .overlay {
      if let workspace, let pane = currentPane, chatKept {
        TerminalChatView(host: host, workspace: workspace, pane: pane, model: chat) {
          showingChat = false
        }
        .allowsHitTesting(!choosing)
        .accessibilityHidden(choosing)
        .transition(.asymmetric(insertion: .identity, removal: .opacity))
      }
    }
    .overlay {
      if let workspace, choosing {
        // Opaque at once, so the terminal never shows through the cards as they come in.
        RexQuickSelect(workspace: workspace, member: host.member).transition(
          .asymmetric(insertion: .identity, removal: .opacity))
      }
    }
    .animation(.snappy, value: choosing)
    .animation(.snappy, value: chatOpen)
    .onChange(of: choosing) { _, now in
      if now {
        composerFocused = false
        host.hideKeyboard()
      } else if openAgentsInChat && chatAvailable {
        showingChat = true
      }
    }
    // Here rather than in the chat, whose closing can end after the next one has started.
    .onChange(of: chatKept) { _, kept in
      if !kept { chat.stop() }
    }
    .onChange(of: showingChat) { _, open in
      guard open else { return }

      composerFocused = false
      host.hideKeyboard()
    }
    .onAppear {
      workspace?.list.follow(host.client)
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
    .animation(.snappy, value: keyboard.panelOpen)
    .sensoryFeedback(.impact(weight: .light), trigger: keyboard.panelOpen)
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
      if let pane = currentPane, !choosing, chatAvailable {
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
        ToolbarItem(placement: .topBarTrailing) { NewTerminalMenu(host: host, workspace: workspace) }
      }
      ToolbarItem(placement: .topBarTrailing) { menu }
    }
    .overlay(alignment: .top) {
      if !chatOpen { status.padding(.top, 6) }
    }
    .sheet(isPresented: $keyboard.editingSnippets) { SnippetsSheet(snippets: app.terminals.snippets) }
    .dictationFailureAlert(keyboard.dictation)
    .onChange(of: session.status) { _, status in
      switch status {
      case .ended:
        TerminalScreen.log.notice(
          "Terminal ended on \(host.client.server.origin.absoluteString, privacy: .public) (target: \(host.member?.name ?? "shown", privacy: .public))"
        )
        composerFocused = false
        host.programEnded()
      case .failed(let message):
        TerminalScreen.log.error(
          "Terminal failed on \(host.client.server.origin.absoluteString, privacy: .public) (target: \(host.member?.name ?? "shown", privacy: .public)): \(message, privacy: .public)"
        )
      case .connecting, .live, .reconnecting:
        break
      }
    }
    .wakes(session)
    .task(id: paneShown ? workspace?.current?.pane.paneKey : nil) {
      guard paneShown, let onScreen, let key = workspace?.current?.pane.paneKey else { return }

      await app.presence.follow { (screen: onScreen, key: key, client: host.client) }
    }
    .onDisappear {
      chat.stop()
      workspace?.list.stopFollowing()
    }
    .onChange(of: phase) { _, phase in
      if phase == .background { host.background() }
    }
  }

  private var workspace: RexWorkspace? {
    if case .rex(let workspace) = host.place { workspace } else { nil }
  }

  private var onScreen: OnScreen? {
    workspace.map { OnScreen(.rex(session: $0.session, block: $0.block), on: app.onScreenVisor(host.member)) }
  }

  @ViewBuilder
  private var heading: some View {
    switch host.place {
    case .shell(_, let name): ShellTitle(session: host.session, name: name).paneHeading()
    case .rex(let workspace): RexTitle(workspace: workspace)
    }
  }

  private var menu: some View {
    Menu("Terminal", systemImage: "ellipsis") {
      NewPaneButton()

      if workspace != nil { PaneMenuItems() }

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
      HStack(spacing: 12) {
        Label(text, systemImage: session.status == .ended ? "power" : "antenna.radiowaves.left.and.right")
          .foregroundStyle(Palette.text)
          .multilineTextAlignment(.center)

        if session.status == .ended {
          Button("Close", action: close).fontWeight(.semibold).foregroundStyle(Palette.accent).disabled(closing)
        }
      }
      .font(.footnote.weight(.medium))
      .padding(.horizontal, 14)
      .padding(.vertical, 8)
      .controlGlass(in: .capsule, interactive: false)
      .padding(.top, 8)
    }
  }

  private func close() {
    guard case .rex(let workspace) = host.place else {
      dismiss()
      return
    }

    guard workspace.rex == nil || workspace.current != nil else {
      if !workspace.reconcileAfterChange() { dismiss() }
      return
    }

    closing = true

    Task {
      await app.rexAct(
        "Couldn't close the pane", session: workspace.session, block: workspace.block, .command(.close),
        workspace: workspace
      ).value
      closing = false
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
        .lineLimit(1)
        .paneTitle()

      if let directory = session.directory {
        Text(directory).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.head)
      }
    }
  }
}

private struct TerminalSurface: UIViewRepresentable {
  let host: TerminalHost
  @Binding var fontSize: Double
  let composing: Bool
  let suppressed: Bool
  let ended: Bool
  let alone: Bool
  let resizing: Bool
  var focus: FocusState<Bool>.Binding

  func makeUIView(context: Context) -> TerminalCanvas {
    let session = host.session
    let keyboard = host.keyboard
    let canvas = TerminalCanvas()

    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
    canvas.send = { [weak session] in session?.send($0) }
    canvas.sendTurns = { [weak session] in session?.scroll($0) }
    canvas.onResize = { [weak session] in session?.resized(columns: $0, rows: $1) }
    canvas.takeModifiers = { [weak keyboard] in keyboard?.takeModifiers() ?? [] }
    canvas.onFontSize = { size in fontSize = Double(size) }
    let choosing = if case .rex(let workspace) = host.place { workspace.switching } else { false }

    canvas.fixedGrid = session.transport.mirrored
    canvas.acceptsInput = !ended
    canvas.focusesOnAppear = alone && !keyboard.panelOpen && !choosing && !suppressed
    canvas.isHidden = suppressed || choosing
    canvas.onKeyboard = { [weak keyboard] in keyboard?.keyboardShown = $0 }
    session.canvas = canvas

    return canvas
  }

  func updateUIView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selectionColor = host.session.selection
    let choosing = if case .rex(let workspace) = host.place { workspace.switching } else { false }

    canvas.focusesOnAppear = alone && !host.keyboard.panelOpen && !choosing && !suppressed
    canvas.holdsGrid = resizing
    canvas.isHidden = suppressed || choosing
    canvas.acceptsInput = !ended
    canvas.openKeyboard =
      composing && !suppressed && !ended
      ? {
        guard !focus.wrappedValue else { return false }

        focus.wrappedValue = true

        return true
      } : nil
  }
}
