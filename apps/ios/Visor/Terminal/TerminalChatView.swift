import SwiftUI
import VisorKit

struct TerminalChatView: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  let workspace: RexWorkspace
  let pane: RexSessions.Pane
  let onOpenTerminal: () -> Void

  @State private var model = TerminalChatModel()
  @State private var draft = TerminalDraftState()
  @State private var answeringQuestion: String?
  @State private var scrollMetrics = TerminalChatScrollMetrics.initial
  @State private var userScrolling = false
  @State private var dictation = Dictation()
  @State private var pickingSession = false
  @FocusState private var composerFocused: Bool

  private let latest = "terminal-chat-latest"

  private var atLatest: Bool { scrollMetrics.atBottom }

  private var tailSignature: String {
    let lastId = model.items.last?.id ?? ""
    let working = model.snapshot?.status == .working && !hasRunningTool

    return "\(model.items.count):\(lastId):\(working)"
  }

  private var draftKey: String {
    TerminalDraftKey.rex(
      server: app.client?.server.origin.absoluteString, session: workspace.session, block: workspace.block)
  }

  var body: some View {
    @Bindable var draft = draft

    ScrollViewReader { proxy in
      transcript
        .onChange(of: model.earlierRevision) { _, _ in
          restoreEarlierAnchor(proxy: proxy)
        }
        .onChange(of: tailSignature) { _, _ in
          if atLatest && !userScrolling && !model.loadingEarlier && model.earlierAnchor == nil {
            proxy.scrollTo(latest, anchor: .bottom)
          }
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
    .animation(.snappy, value: model.snapshot?.question?.id)
    .terminalDrafts(key: draftKey, draft: draft)
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey)
    .task(id: draftKey) {
      guard let client = app.client else { return }

      model.start(client: client, session: workspace.session, block: workspace.block)
    }
    .onDisappear {
      model.stop()
      dictation.cancel()
    }
    .onChange(of: app.wakes) { model.reconnect() }
    .sheet(isPresented: $pickingSession) {
      if let snapshot = model.snapshot {
        TerminalSessionPickerSheet(
          snapshot: snapshot,
          selectedSessionId: model.selectedSessionId,
          onSelectSession: selectSession,
          onOpenResumePicker: openResumePicker)
      }
    }
  }

  private var transcript: some View {
    ScrollView {
      // Eager VStack avoids SwiftUI's LazyVStack blank-viewport bug when images, keyboards, or
      // attachment trays resize the safe area while new messages arrive, and keeps scrollTo exact.
      VStack(alignment: .leading, spacing: 18) {
        transcriptContent

        Color.clear.frame(height: 1).id(latest)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)
    }
    .id(model.snapshot == nil)
    .defaultScrollAnchor(.bottom)
    .scrollDismissesKeyboard(.immediately)
    .simultaneousGesture(TapGesture().onEnded { composerFocused = false })
    .onScrollPhaseChange { _, phase in
      if phase == .interacting {
        userScrolling = true
      } else if phase == .idle {
        userScrolling = false
      }
    }
    .onScrollGeometryChange(for: TerminalChatScrollMetrics.self) { geometry in
      TerminalChatScrollMetrics(geometry)
    } action: { _, next in
      scrollMetrics = next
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
        Button {
          model.loadEarlier()
        } label: {
          Group {
            if model.loadingEarlier { MascotDashes(color: Palette.muted) } else { Text("Show earlier") }
          }
          .font(.subheadline.weight(.medium))
          .frame(maxWidth: .infinity, minHeight: 20)
        }
        .buttonStyle(.glass)
        .disabled(model.loadingEarlier)
      }

      if model.items.isEmpty {
        TerminalChatEmpty(
          snapshot: snapshot,
          program: pane.program,
          onOpenTerminal: onOpenTerminal,
          onPickSession: { pickingSession = true })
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

  private var footer: some View {
    @Bindable var draft = draft
    let working = model.snapshot?.status == .working

    return VStack(spacing: 10) {
      if let question = model.snapshot?.question {
        QuestionPrompt(
          items: question.questions.map { item in
            .init(
              question: item.question, header: item.header, multiSelect: item.multiSelect == true,
              options: item.options.map { .init(label: $0.label, description: $0.description) })
          },
          sending: answeringQuestion == question.id
        ) { answers in
          answerQuestion(
            question,
            answers: answers.map { TerminalChatQuestionAnswer(selectedIndices: $0.selected, customText: $0.custom) })
        }
        .id(question.id)
        .transition(.move(edge: .bottom).combined(with: .opacity))
      } else {
        if let snapshot = model.snapshot, snapshot.status == .blocked {
          TerminalChatBlockedBar(
            tool: snapshot.tools.last,
            revision: snapshot.revision,
            onAllow: { answerBlocked(.allow) },
            onCancel: { answerBlocked(.deny) },
            onOpenTerminal: onOpenTerminal
          )
          .transition(.move(edge: .bottom).combined(with: .opacity))
        }

        ComposerCard(
          text: $draft.text, focused: $composerFocused, placeholder: placeholder, mode: .message,
          dictation: dictation, canSend: draft.canSend, working: working, attach: { draft.attaching = true },
          tray: draft.tray(), chips: composerChips, send: send, stop: { model.interrupt(session: host.session) }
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
        selectedSessionId: model.selectedSessionId,
        onSelectModel: switchModel,
        onOpenModelPicker: openModelPicker,
        onThinking: setThinking,
        onSelectSession: selectSession,
        onOpenResumePicker: openResumePicker,
        onCompact: compactSession)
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
    draft.text = draft.text.isEmpty ? prompt : "\(draft.text)\n\n\(prompt)"
    composerFocused = true
  }

  private func switchModel(_ modelId: String) {
    guard let command = TerminalChatSnapshot.modelSwitchCommand(modelId, harness: model.snapshot?.harness) else {
      openModelPicker()

      return
    }

    Task {
      if await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app) {
        model.noteModelSwitch(modelId)
      }
    }
  }

  // A level goes in after the agent's own command; none, or an agent that takes none, opens its menu.
  private func setThinking(_ argument: String) {
    switch TerminalChatSnapshot.thinkingCommand(harness: model.snapshot?.harness, argument: argument) {
    case .command(let command)?:
      Task {
        _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
      }

      if argument.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { onOpenTerminal() }
    case .error(let message)?: app.failure = message
    case nil: break
    }
  }

  private func openModelPicker() {
    let command = TerminalChatSnapshot.modelPickerCommand(harness: model.snapshot?.harness)

    Task {
      _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
    }

    onOpenTerminal()
  }

  // The chat follows the session the terminal runs, so it switches only when the terminal can.
  private func selectSession(_ sessionId: String) {
    let snapshot = model.snapshot

    guard snapshot?.sessionId != sessionId else { return }

    // A working agent would take the picker's keys as input.
    guard snapshot?.status != .working else { return }

    guard let command = TerminalChatSnapshot.resumeSessionCommand(harness: snapshot?.harness, sessionId: sessionId)
    else { return openResumePicker() }

    model.selectSession(sessionId)

    Task {
      _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
    }
  }

  private func openResumePicker() {
    let command = TerminalChatSnapshot.resumePickerCommand(harness: model.snapshot?.harness)

    Task {
      _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
    }

    onOpenTerminal()
  }

  private func compactSession(_ focus: String) {
    let trimmed = focus.trimmingCharacters(in: .whitespacesAndNewlines)
    let base = TerminalChatSnapshot.compactCommand
    let command = trimmed.isEmpty ? base : "\(base) \(trimmed)"

    Task {
      _ = await TerminalPromptSender.send(text: command, attachments: [], to: host.session, app: app)
    }
  }

  private func answerQuestion(_ question: TerminalChatQuestion, answers: [TerminalChatQuestionAnswer]) {
    let steps = question.encodeAnswers(answers)

    guard !steps.isEmpty else { return }

    answeringQuestion = question.id

    // Held after sending until the agent moves on, so a second tap can't answer twice.
    Task {
      let sent = await host.session.send(steps: steps)

      if !sent, answeringQuestion == question.id { answeringQuestion = nil }
    }
  }

  private func answerBlocked(_ action: RexRespondAction) {
    Task {
      do {
        if try await !model.respond(action) {
          app.failure = "The terminal is asking something else now. Check it there."
        }
      } catch {
        app.failure = "Couldn't answer the terminal: \(error.localizedDescription)"
      }
    }
  }

  private func send() {
    let typed = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if TerminalChatSnapshot.thinkingLevels(harness: model.snapshot?.harness) != nil,
      SlashCommands.run(typed, in: [SlashCommand("thinking", run: setThinking)])
    {
      draft.text = ""

      return
    }

    draft.send(key: draftKey, dictation: dictation, to: host.session, app: app)
  }
}

private struct TerminalChatScrollMetrics: Equatable {
  let distanceFromBottom: CGFloat
  let scrollable: Bool

  static let initial = Self(distanceFromBottom: 0, scrollable: false)

  init(distanceFromBottom: CGFloat, scrollable: Bool) {
    self.distanceFromBottom = distanceFromBottom
    self.scrollable = scrollable
  }

  init(_ geometry: ScrollGeometry) {
    let visibleHeight = geometry.visibleRect.height
    let contentHeight = geometry.contentSize.height

    self.scrollable = contentHeight > visibleHeight + 24
    self.distanceFromBottom = max(0, contentHeight - geometry.visibleRect.maxY)
  }

  var atBottom: Bool { !scrollable || distanceFromBottom <= 80 }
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
        if let thinking = message.thinking {
          ThinkingTrace(text: thinking)
        } else if !message.text.isEmpty || !(message.images ?? []).isEmpty {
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
