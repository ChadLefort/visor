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
  @State private var answeringQuestion: String?
  @State private var showing = false
  @State private var scrollPosition = ScrollPosition(edge: .bottom)
  @State private var scrollMetrics = TerminalChatScrollMetrics.initial
  @State private var stickingToBottom = true
  @State private var userScrolling = false
  @State private var hasScrolledAway = false
  @State private var jumpTask: Task<Void, Never>?
  @State private var dictation = Dictation()
  @FocusState private var composerFocused: Bool

  private let latest = "terminal-chat-latest"

  private var atLatest: Bool { scrollMetrics.atBottom }

  var body: some View {
    ScrollViewReader { proxy in
      transcript(proxy: proxy)
        .onChange(of: model.earlierRevision) { _, _ in
          handleEarlierLoaded(proxy: proxy)
        }
        .onChange(of: model.snapshot?.revision) { _, _ in
          if (atLatest || stickingToBottom) && !userScrolling && !model.loadingEarlier && model.earlierAnchor == nil {
            scrollToBottomImmediately(proxy: proxy)
          }
        }
        .onChange(of: model.snapshot?.sessionId) { oldId, newId in
          guard oldId != nil, oldId != newId else { return }

          hasScrolledAway = false
          stickingToBottom = true
          scrollToBottomImmediately(proxy: proxy)
        }
        .overlay(alignment: .bottomTrailing) {
          if !atLatest {
            Button {
              scrollToLatest(proxy: proxy)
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
    .animation(.snappy, value: model.snapshot?.question?.id)
    .terminalAttachmentPickers(attaching: $attaching, attachments: $attachments, showing: showing)
    .task(id: "\(workspace.session):\(workspace.block)") {
      guard let client = app.client else { return }

      hasScrolledAway = false
      stickingToBottom = true
      model.start(client: client, session: workspace.session, block: workspace.block)
    }
    .onAppear { showing = true }
    .onDisappear {
      showing = false
      jumpTask?.cancel()
      jumpTask = nil
      model.stop()
      dictation.cancel()

      if !sending { for attachment in attachments { attachment.discard() } }
    }
    .onChange(of: app.wakes) { model.reconnect() }
  }

  private func transcript(proxy: ScrollViewProxy) -> some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 18) {
        transcriptContent

        Color.clear.frame(height: 1).id(latest)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
    }
    .id(model.snapshot == nil)
    .scrollPosition($scrollPosition)
    .defaultScrollAnchor(.bottom)
    .scrollDismissesKeyboard(.immediately)
    .simultaneousGesture(TapGesture().onEnded { composerFocused = false })
    .onScrollPhaseChange { _, phase in
      if phase == .interacting {
        userScrolling = true
        stickingToBottom = false
        jumpTask?.cancel()
        jumpTask = nil
      } else if phase == .idle {
        userScrolling = false
      }
    }
    .onScrollGeometryChange(for: TerminalChatScrollMetrics.self) { geometry in
      TerminalChatScrollMetrics(geometry)
    } action: { previous, next in
      scrollMetrics = next

      if !next.atBottom {
        hasScrolledAway = true
      }

      // LazyVStack materializes offscreen tall rows while jumping down; keep following through to
      // the true bottom until we land or the user takes over scrolling.
      if stickingToBottom && !userScrolling && !model.loadingEarlier && model.earlierAnchor == nil
        && next.contentHeight != previous.contentHeight && !next.atExactBottom
      {
        scrollToBottomImmediately(proxy: proxy)
      }

      maybeLoadEarlier(metrics: next)
    }
    .pinnedBar(.top, inset: false) {
      VStack(spacing: 6) {
        ConnectionBanner(trouble: model.status.trouble) { model.reconnect() }

        if let snapshot = model.snapshot, needsHeader(snapshot) {
          TerminalChatHeader(
            snapshot: snapshot,
            switchingSession: model.switchingSession,
            onSelectModel: switchModel,
            onOpenModelPicker: openModelPicker,
            onSelectSession: { model.selectSession($0) })
        }
      }
    }
  }

  @ViewBuilder
  private var transcriptContent: some View {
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
      if model.canLoadEarlier || model.loadingEarlier {
        topLoadTrigger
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

  private var topLoadTrigger: some View {
    Group {
      if model.loadingEarlier {
        SentinelDashes(color: Palette.muted)
      } else {
        Color.clear
      }
    }
    .frame(maxWidth: .infinity, minHeight: model.loadingEarlier ? 22 : 1)
    .onAppear {
      if hasScrolledAway || !scrollMetrics.scrollable {
        stickingToBottom = false
        model.loadEarlier()
      }
    }
  }

  private func maybeLoadEarlier(metrics: TerminalChatScrollMetrics) {
    guard model.canLoadEarlier, !model.loadingEarlier, !model.switchingSession else { return }

    let pulledPastTop = metrics.distanceFromTop < -12
    let shortTranscript = !metrics.scrollable && metrics.contentHeight > 0
    let scrolledNearTop = hasScrolledAway && metrics.nearTop

    guard pulledPastTop || shortTranscript || scrolledNearTop else { return }

    stickingToBottom = false
    model.loadEarlier()
  }

  private func handleEarlierLoaded(proxy: ScrollViewProxy) {
    let anchor = model.earlierAnchor

    model.consumeEarlierAnchor()

    Task { @MainActor in
      // Let LazyVStack register the newly prepended rows before restoring the anchor.
      await Task.yield()

      if let anchor {
        proxy.scrollTo(anchor, anchor: .top)
      }

      try? await Task.sleep(for: .milliseconds(80))
      maybeLoadEarlier(metrics: scrollMetrics)
    }
  }

  private func scrollToBottomImmediately(proxy: ScrollViewProxy) {
    scrollPosition.scrollTo(edge: .bottom)
    proxy.scrollTo(latest, anchor: .bottom)
  }

  private func scrollToLatest(proxy: ScrollViewProxy) {
    jumpTask?.cancel()
    stickingToBottom = true

    withAnimation(.snappy) {
      scrollPosition.scrollTo(edge: .bottom)
    }

    // Re-settle at the true bottom as LazyVStack instantiates previously offscreen tall rows.
    jumpTask = Task { @MainActor in
      for _ in 0..<8 {
        try? await Task.sleep(for: .milliseconds(70))

        guard !Task.isCancelled, stickingToBottom, !userScrolling else { return }

        if scrollMetrics.atExactBottom { return }

        scrollToBottomImmediately(proxy: proxy)
      }
    }
  }

  private var footer: some View {
    let canSend = !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !attachments.isEmpty
    let working = model.snapshot?.status == .working

    return VStack(spacing: 10) {
      if let question = model.snapshot?.question {
        TerminalChatQuestionPrompt(question: question, sending: answeringQuestion == question.id) { answers in
          answerQuestion(question, answers: answers)
        }
        .id(question.id)
        .transition(.move(edge: .bottom).combined(with: .opacity))
      } else {
        if let snapshot = model.snapshot, snapshot.status == .blocked {
          TerminalChatBlockedBar(
            toolName: snapshot.tools.last?.name,
            onCancel: { model.cancel(host: host) },
            onOpenTerminal: onOpenTerminal
          )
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
    let hasModel = !(snapshot.model ?? "").isEmpty || !snapshot.models.isEmpty || snapshot.harness != nil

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

  private func switchModel(_ modelId: String) {
    Task {
      _ = await TerminalPromptSender.send(
        text: TerminalChatSnapshot.modelSwitchCommand(modelId), attachments: [], to: host.session, app: app)
    }
  }

  private func openModelPicker() {
    Task {
      _ = await TerminalPromptSender.send(text: "/model", attachments: [], to: host.session, app: app)
    }

    onOpenTerminal()
  }

  private func answerQuestion(_ question: TerminalChatQuestion, answers: [TerminalChatQuestionAnswer]) {
    let steps = question.encodeAnswers(answers)

    guard !steps.isEmpty else { return }

    answeringQuestion = question.id

    Task {
      await TerminalPromptSender.send(steps: steps, to: host.session)

      if answeringQuestion == question.id { answeringQuestion = nil }
    }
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

private struct TerminalChatScrollMetrics: Equatable {
  let distanceFromTop: CGFloat
  let distanceFromBottom: CGFloat
  let contentHeight: CGFloat
  let scrollable: Bool

  static let initial = Self(distanceFromTop: 0, distanceFromBottom: 0, contentHeight: 0, scrollable: false)

  init(distanceFromTop: CGFloat, distanceFromBottom: CGFloat, contentHeight: CGFloat, scrollable: Bool) {
    self.distanceFromTop = distanceFromTop
    self.distanceFromBottom = distanceFromBottom
    self.contentHeight = contentHeight
    self.scrollable = scrollable
  }

  init(_ geometry: ScrollGeometry) {
    let visibleHeight = geometry.visibleRect.height
    let contentHeight = geometry.contentSize.height

    self.contentHeight = contentHeight
    self.scrollable = contentHeight > visibleHeight + 24
    self.distanceFromTop = geometry.visibleRect.minY
    self.distanceFromBottom = max(0, contentHeight - geometry.visibleRect.maxY)
  }

  var atBottom: Bool { !scrollable || distanceFromBottom <= 80 }
  var atExactBottom: Bool { !scrollable || distanceFromBottom <= 10 }
  var nearTop: Bool { distanceFromTop <= 180 }
}

private struct TerminalChatHeader: View {
  let snapshot: TerminalChatSnapshot
  let switchingSession: Bool
  let onSelectModel: (String) -> Void
  let onOpenModelPicker: () -> Void
  let onSelectSession: (String) -> Void

  var body: some View {
    HStack(spacing: 8) {
      if showModelMenu {
        Menu {
          ForEach(snapshot.models) { choice in
            Button {
              onSelectModel(choice.id)
            } label: {
              if isActiveModel(choice) {
                Label(Self.modelTitle(choice), systemImage: "checkmark")
              } else {
                Text(Self.modelTitle(choice))
              }
            }
          }

          Divider()

          Button("Open /model in terminal", action: onOpenModelPicker)
        } label: {
          HStack(spacing: 5) {
            Text(activeModelLabel)
              .font(.mono(12))
              .lineLimit(1)
            Image(systemName: "chevron.up.chevron.down")
              .font(.caption2.weight(.semibold))
          }
          .foregroundStyle(Palette.text)
          .padding(.horizontal, 10)
          .frame(minHeight: 28)
          .glassEffect(Palette.glass.interactive(), in: .capsule)
        }
        .accessibilityLabel("Switch model")
      }

      Spacer(minLength: 4)

      if snapshot.candidates.count > 1 || snapshot.state == .ambiguous {
        Menu {
          Section("Transcripts") {
            ForEach(snapshot.candidates) { candidate in
              Button {
                onSelectSession(candidate.id)
              } label: {
                if candidate.active {
                  Label(Self.sessionTitle(candidate), systemImage: "checkmark")
                } else {
                  Text(Self.sessionTitle(candidate))
                }

                if let updated = Self.relativeTime(candidate.updatedAt) {
                  Text(updated)
                }
              }
            }
          }
        } label: {
          HStack(spacing: 5) {
            if switchingSession {
              ProgressView().controlSize(.mini)
            }
            Text(activeTitle)
              .font(.caption.weight(.medium))
              .lineLimit(1)
              .truncationMode(.tail)
            Image(systemName: "chevron.up.chevron.down")
              .font(.caption2.weight(.semibold))
          }
          .foregroundStyle(Palette.text)
          .padding(.horizontal, 10)
          .frame(maxWidth: 185, minHeight: 28)
          .glassEffect(Palette.glass.interactive(), in: .capsule)
        }
        .accessibilityLabel("Switch transcript")
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 4)
  }

  private var showModelMenu: Bool {
    !(snapshot.model ?? "").isEmpty || !snapshot.models.isEmpty || snapshot.harness != nil
  }

  private var activeModelLabel: String {
    if let current = snapshot.model, !current.isEmpty { return current }

    return "Model"
  }

  private func isActiveModel(_ choice: VisorKit.TerminalChatModel) -> Bool {
    snapshot.model == choice.id || snapshot.model == choice.label
  }

  private static func modelTitle(_ choice: VisorKit.TerminalChatModel) -> String {
    choice.label.isEmpty ? choice.id : choice.label
  }

  private var activeTitle: String {
    if let active = snapshot.candidates.first(where: \.active) { return Self.sessionTitle(active) }

    return "Transcripts"
  }

  private static func sessionTitle(_ session: TerminalChatSession) -> String {
    if let title = session.title, !title.isEmpty { return title }

    return String(session.id.prefix(12))
  }

  private static func relativeTime(_ iso: String) -> String? {
    let parser = ISO8601DateFormatter()

    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    guard let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }

    return date.formatted(.relative(presentation: .named))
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
  let toolName: String?
  let onCancel: () -> Void
  let onOpenTerminal: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Image(systemName: "hand.raised.fill")
          .foregroundStyle(Palette.yellow)

        Text(message)
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      HStack(spacing: 8) {
        Button("Cancel", action: onCancel)
          .font(.subheadline.weight(.medium))
          .buttonStyle(.glass)

        Spacer(minLength: 0)

        Button("Open Terminal", action: onOpenTerminal)
          .font(.subheadline.weight(.semibold))
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }

  private var message: String {
    if let toolName, !toolName.isEmpty { return "\(toolName) waiting for approval" }

    return "Waiting for input in terminal"
  }
}
