import SwiftUI
import VisorKit

/// Native chat view layered over a live Rex terminal pane running a supported agent CLI.
struct TerminalChatView: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  let workspace: RexWorkspace
  let pane: RexSessions.Pane
  let onOpenTerminal: () -> Void

  @State private var model = TerminalChatModel()
  @State private var draft = ""
  @State private var attachments: [TerminalAttachment] = []
  @State private var uploading: Set<UUID> = []
  @State private var attaching = false
  @State private var sending = false
  @State private var showing = false
  @State private var atLatest = true
  @State private var dictation = Dictation()
  @FocusState private var composerFocused: Bool

  private let latest = "terminal-chat-latest"

  var body: some View {
    ScrollViewReader { proxy in
      transcript
        .onChange(of: model.earlierAnchor) { _, anchor in
          if let anchor { proxy.scrollTo(anchor, anchor: .top) }
        }
        .overlay(alignment: .bottomTrailing) {
          if !atLatest {
            Button {
              withAnimation(.snappy) { proxy.scrollTo(latest, anchor: .bottom) }
            } label: {
              Image(systemName: "arrow.down")
                .font(.system(size: 17, weight: .medium))
                .frame(width: 44, height: 44)
            }
            .foregroundStyle(Palette.text)
            .glassEffect(Palette.glass.interactive(), in: .circle)
            .padding(.trailing, 16)
            .padding(.bottom, 12)
            .accessibilityLabel("Jump to latest")
            .transition(.scale.combined(with: .opacity))
          }
        }
        .safeAreaInset(edge: .bottom) {
          footer
        }
    }
    .screenBackground()
    .animation(.snappy, value: atLatest)
    .animation(.snappy, value: model.snapshot?.status == .blocked)
    .terminalAttachmentPickers(attaching: $attaching, attachments: $attachments, showing: showing)
    .task(id: "\(workspace.session):\(workspace.block)") {
      guard let client = app.client else { return }

      model.start(client: client, session: workspace.session, block: workspace.block)
    }
    .onAppear { showing = true }
    .onDisappear {
      showing = false
      model.stop()
      dictation.cancel()

      if !sending { for attachment in attachments { attachment.discard() } }
    }
    .onChange(of: app.wakes) { model.reconnect() }
  }

  private var transcript: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 18) {
        if model.connecting {
          TranscriptGhost()
        } else if let error = model.error, model.snapshot == nil {
          ContentUnavailableView {
            Label("Chat view unavailable", systemImage: "exclamationmark.triangle")
          } description: {
            Text(error)
          } actions: {
            Button("Try again") { model.reconnect() }.buttonStyle(.glassProminent)
          }
          .padding(.top, 40)
        } else if let snapshot = model.snapshot {
          if model.canLoadEarlier {
            Button {
              model.loadEarlier()
            } label: {
              Group {
                if model.loadingEarlier { SentinelDashes(color: Palette.muted) } else { Text("Load earlier") }
              }
              .font(.subheadline.weight(.medium))
              .frame(maxWidth: .infinity, minHeight: 20)
            }
            .buttonStyle(.glass)
          }

          if model.items.isEmpty {
            TerminalChatEmpty(
              snapshot: snapshot, program: pane.program, onOpenTerminal: onOpenTerminal)
          } else {
            ForEach(model.items) { item in
              TerminalChatRow(
                item: item, snapshot: snapshot, program: pane.program, lastBatch: isLastBatch(item),
                onAsk: askAboutTool
              )
              .id(item.id)
            }
          }

          if snapshot.status == .working && !hasRunningTool {
            ThinkingRow(assistantName: agentName(snapshot), detail: snapshot.thinking) {
              RexProgramMark(program: pane.program, size: 18)
            }
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)

      Color.clear.frame(height: 1).id(latest)
    }
    .id(model.snapshot == nil)
    .defaultScrollAnchor(.bottom)
    .scrollDismissesKeyboard(.immediately)
    .simultaneousGesture(TapGesture().onEnded { composerFocused = false })
    .onScrollGeometryChange(for: Bool.self) { geometry in
      geometry.contentOffset.y + geometry.containerSize.height >= geometry.contentSize.height - 120
    } action: { _, isNear in
      atLatest = isNear
    }
    .pinnedBar(.top, inset: false) {
      VStack(spacing: 6) {
        ConnectionBanner(trouble: model.status.trouble) { model.reconnect() }

        if let snapshot = model.snapshot, needsHeader(snapshot) {
          TerminalChatHeader(snapshot: snapshot) { model.selectSession($0) }
        }
      }
    }
  }

  private var footer: some View {
    let canSend = !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !attachments.isEmpty
    let working = model.snapshot?.status == .working

    return VStack(spacing: 10) {
      if model.snapshot?.status == .blocked {
        TerminalChatBlockedBar(onOpenTerminal: onOpenTerminal)
          .transition(.move(edge: .bottom).combined(with: .opacity))
      }

      ComposerCard<EmptyView>(
        text: $draft, focused: $composerFocused, placeholder: placeholder, mode: .message, dictation: dictation,
        canSend: canSend && !sending, working: working, attach: { attaching = true }, tray: tray, chips: nil,
        send: send, stop: { model.interrupt(host: host) }
      )
      .padding(.horizontal, 12)
      .padding(.bottom, 6)
    }
    .composerFade()
  }

  private var tray: AttachmentTray? {
    TerminalAttachment.tray(attachments: attachments, uploading: uploading) { index in
      attachments.remove(at: index).discard()
    }
  }

  private var placeholder: String {
    let name = model.snapshot.map(agentName) ?? pane.program ?? "agent"

    return "Message \(name)"
  }

  private var hasRunningTool: Bool {
    if !(model.snapshot?.tools.isEmpty ?? true) { return true }

    return model.items.contains { item in
      switch item {
      case .batch(_, let calls): calls.contains(where: \.running)
      case .tool(let call): call.running
      case .message: false
      }
    }
  }

  private func agentName(_ snapshot: TerminalChatSnapshot) -> String {
    snapshot.name.isEmpty ? (pane.program ?? "Agent") : snapshot.name
  }

  private func needsHeader(_ snapshot: TerminalChatSnapshot) -> Bool {
    let hasModel = !(snapshot.model ?? "").isEmpty

    return hasModel || snapshot.candidates.count > 1 || snapshot.state == .ambiguous
  }

  private func isLastBatch(_ item: TimelineItem) -> Bool {
    guard case .batch = item else { return false }

    return model.items.last?.id == item.id
  }

  private func askAboutTool(_ prompt: String) {
    draft = draft.isEmpty ? prompt : "\(draft)\n\n\(prompt)"
    composerFocused = true
  }

  private func send() {
    if dictation.active { dictation.cancel() }

    sending = true
    uploading = Set(attachments.map(\.id))

    let text = draft
    let pending = attachments

    Task {
      defer {
        sending = false
        uploading = []
      }

      let sent = await TerminalPromptSender.send(
        text: text, attachments: pending, to: host.session, app: app,
        onUploaded: { uploading.remove($0) })

      guard sent else { return }

      draft = ""
      attachments = []
    }
  }
}

private struct TerminalChatHeader: View {
  let snapshot: TerminalChatSnapshot
  let onSelectSession: (String) -> Void

  var body: some View {
    HStack(spacing: 8) {
      if let model = snapshot.model, !model.isEmpty {
        Text(model)
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .padding(.horizontal, 10)
          .frame(minHeight: 28)
          .background(Palette.panel, in: .capsule)
          .overlay(Capsule().stroke(Palette.borderSubtle))
      }

      Spacer(minLength: 0)

      if snapshot.candidates.count > 1 || snapshot.state == .ambiguous {
        Menu {
          ForEach(snapshot.candidates) { candidate in
            Button {
              onSelectSession(candidate.id)
            } label: {
              if candidate.active {
                Label(Self.sessionTitle(candidate), systemImage: "checkmark")
              } else {
                Text(Self.sessionTitle(candidate))
              }
            }
          }
        } label: {
          HStack(spacing: 5) {
            Text(activeTitle)
              .font(.caption.weight(.medium))
              .lineLimit(1)
            Image(systemName: "chevron.up.chevron.down")
              .font(.caption2.weight(.semibold))
          }
          .foregroundStyle(Palette.text)
          .padding(.horizontal, 10)
          .frame(minHeight: 28)
          .glassEffect(Palette.glass.interactive(), in: .capsule)
        }
        .accessibilityLabel("Switch session")
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 4)
  }

  private var activeTitle: String {
    if let active = snapshot.candidates.first(where: \.active) { return Self.sessionTitle(active) }

    return "Choose session"
  }

  private static func sessionTitle(_ session: TerminalChatSession) -> String {
    if let title = session.title, !title.isEmpty { return title }

    return String(session.id.prefix(12))
  }
}

private struct TerminalChatRow: View {
  let item: TimelineItem
  let snapshot: TerminalChatSnapshot
  let program: String?
  let lastBatch: Bool
  let onAsk: (String) -> Void

  var body: some View {
    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, working: lastBatch && snapshot.status == .working, onAsk: onAsk)
    case .tool(let call):
      StandaloneTool(call: call, onAsk: onAsk)
    case .message(let message):
      switch message.role {
      case .user:
        if let shell = message.shell {
          ShellMessage(shell: shell)
        } else if message.isReport {
          NoteMessage(message: message)
        } else {
          UserBubble(message: message)
        }
      case .assistant:
        if !message.text.isEmpty || !(message.images ?? []).isEmpty {
          AssistantMessage(
            text: message.text, images: message.images ?? [],
            assistantName: snapshot.name.isEmpty ? (program ?? "Agent") : snapshot.name
          ) {
            RexProgramMark(program: program, size: 18)
          }
        }
      case .system:
        NoteMessage(message: message)
      case .tool:
        if message.isToolCall {
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], working: false, onAsk: onAsk)
        }
      }
    }
  }
}

private struct TerminalChatEmpty: View {
  let snapshot: TerminalChatSnapshot
  let program: String?
  let onOpenTerminal: () -> Void

  var body: some View {
    let name = snapshot.name.isEmpty ? (program ?? "agent") : snapshot.name

    VStack(spacing: 12) {
      RexProgramMark(program: program, size: 28)

      switch snapshot.state {
      case .waiting:
        Text("Waiting for \(name)...")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
      case .unsupported:
        Text("Chat view isn't available for \(name).")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
        Button("Open Terminal", action: onOpenTerminal)
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
      case .ambiguous:
        Text("Multiple \(name) sessions match this pane. Pick one above.")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .multilineTextAlignment(.center)
      case .ready:
        Text("No messages yet.")
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.top, 56)
  }
}

private struct TerminalChatBlockedBar: View {
  let onOpenTerminal: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      Image(systemName: "hand.raised.fill")
        .foregroundStyle(Palette.yellow)

      Text("Waiting for input in terminal")
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      Button("Open Terminal", action: onOpenTerminal)
        .font(.subheadline.weight(.semibold))
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }
}
