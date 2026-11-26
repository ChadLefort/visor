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
  @State private var loadedDraftKey: String?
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
  /// One-shot gate: disarms on each load and only re-arms once the viewport leaves the top zone,
  /// preventing a single scroll-up from cascading 3-4 consecutive chunk loads.
  @State private var armedForEarlier = false
  @State private var jumpTask: Task<Void, Never>?
  @State private var dictation = Dictation()
  @FocusState private var composerFocused: Bool

  private let latest = "terminal-chat-latest"

  private var atLatest: Bool { scrollMetrics.atBottom }

  private var draftKey: String {
    DraftStore.terminalKey(
      server: app.client?.server.origin.absoluteString, session: workspace.session, block: workspace.block)
  }

  var body: some View {
    ScrollViewReader { proxy in
      transcript(proxy: proxy)
        .onChange(of: model.earlierRevision) { _, _ in
          restoreEarlierAnchor(proxy: proxy)
        }
        .onChange(of: model.snapshot?.revision) { _, _ in
          if (atLatest || stickingToBottom) && !userScrolling && !model.loadingEarlier && model.earlierAnchor == nil {
            scrollToBottomImmediately(proxy: proxy)
          }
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
    .task(id: draftKey) {
      loadSavedDraft()

      guard let client = app.client else { return }

      hasScrolledAway = false
      armedForEarlier = false
      stickingToBottom = true
      model.start(client: client, session: workspace.session, block: workspace.block)
    }
    .onChange(of: draft) { _, next in
      guard loadedDraftKey == draftKey else { return }

      DraftStore.shared.set(next, for: draftKey)
    }
    .onAppear {
      showing = true
      loadSavedDraft()
    }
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

  private func loadSavedDraft() {
    let key = draftKey

    guard loadedDraftKey != key else { return }

    loadedDraftKey = key
    draft = DraftStore.shared.draft(for: key)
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

      if next.awayFromTop {
        armedForEarlier = true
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
      ConnectionBanner(trouble: model.status.trouble) { model.reconnect() }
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
        topLoadIndicator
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

  // Constant height prevents a layout shift when the loading indicator fades in and out.
  private var topLoadIndicator: some View {
    SentinelDashes(color: Palette.muted)
      .opacity(model.loadingEarlier ? 1 : 0)
      .frame(maxWidth: .infinity, minHeight: 28)
      .animation(.easeInOut(duration: 0.2), value: model.loadingEarlier)
  }

  private func maybeLoadEarlier(metrics: TerminalChatScrollMetrics) {
    guard model.canLoadEarlier, !model.loadingEarlier else { return }

    let pulledPastTop = userScrolling && metrics.distanceFromTop < -20
    let shortTranscript = !metrics.scrollable && metrics.contentHeight > 0 && !armedForEarlier
    let reachedTop = armedForEarlier && hasScrolledAway && metrics.nearTop

    guard pulledPastTop || shortTranscript || reachedTop else { return }

    armedForEarlier = false
    stickingToBottom = false
    model.loadEarlier()
  }

  private func restoreEarlierAnchor(proxy: ScrollViewProxy) {
    let anchor = model.earlierAnchor

    model.consumeEarlierAnchor()

    guard let anchor else { return }

    // Restore without animation right after the new rows commit so the message at the top stays put.
    Task { @MainActor in
      await Task.yield()

      var transaction = Transaction()

      transaction.disablesAnimations = true
      withTransaction(transaction) {
        proxy.scrollTo(anchor, anchor: .top)
      }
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

        ComposerCard(
          text: $draft, focused: $composerFocused, placeholder: placeholder, mode: .message, dictation: dictation,
          canSend: canSend && !sending, working: working, attach: { attaching = true }, tray: tray,
          chips: composerChips, send: send, stop: { model.interrupt(host: host) }
        )
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
      }
    }
    .composerFade()
  }

  @ViewBuilder
  private var composerChips: some View {
    if let snapshot = model.snapshot, snapshot.harness != nil {
      TerminalChatStatusChips(
        snapshot: snapshot,
        onSelectModel: switchModel,
        onOpenModelPicker: openModelPicker,
        onCompact: compactSession)
    }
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

  private func compactSession(_ focus: String) {
    let trimmed = focus.trimmingCharacters(in: .whitespacesAndNewlines)
    let command = trimmed.isEmpty ? "/compact" : "/compact \(trimmed)"

    Task {
      _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
    }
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
    let key = draftKey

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
      DraftStore.shared.set("", for: key)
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
  var nearTop: Bool { distanceFromTop <= 100 }
  var awayFromTop: Bool { distanceFromTop >= 260 }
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
