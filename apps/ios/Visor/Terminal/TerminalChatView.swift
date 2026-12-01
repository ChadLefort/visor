import SwiftUI
import VisorKit

struct TerminalChatView: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  let workspace: RexWorkspace
  let pane: RexSessions.Pane
  let model: TerminalChatModel
  let onOpenTerminal: () -> Void

  @State private var draft = TerminalDraftState()
  @State private var answeringQuestion: String?
  @State private var dictation = Dictation()
  @State private var pickingSession = false
  @State private var menus = TerminalPaneMenus()
  @FocusState private var composerFocused: Bool

  private var draftKey: String {
    TerminalDraftKey.rex(
      server: app.client?.server.origin.absoluteString, session: workspace.session, block: workspace.block)
  }

  var body: some View {
    TerminalChatTranscript(
      model: model, program: pane.program, assistantName: model.snapshot.map(agentName) ?? "Agent", onAsk: askAboutTool,
      onOpenTerminal: onOpenTerminal, onPickSession: { pickingSession = true }, onTap: { composerFocused = false }
    )
    .safeAreaInset(edge: .bottom) {
      footer
    }
    .screenBackground()
    .animation(.snappy, value: model.snapshot?.status == .blocked)
    .animation(.snappy, value: model.snapshot?.question?.id)
    .terminalDrafts(key: draftKey, draft: draft)
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey)
    .task(id: draftKey) {
      guard let client = app.client else { return }

      model.start(client: client, session: workspace.session, block: workspace.block)
    }
    .onDisappear { dictation.cancel() }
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
      } else if model.snapshot?.agentId == nil {
        // A subagent's transcript is only read; the session's draft waits for it.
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
        .terminalMenus(text: $draft.text, commands: commands, pane: workspace, menus: menus)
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

  private func agentName(_ snapshot: TerminalChatSnapshot) -> String {
    snapshot.name.isEmpty ? (pane.program ?? "Agent") : snapshot.name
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
      if await typeCommand(command) {
        model.noteModelSwitch(modelId)
      }
    }
  }

  private func setThinking(_ argument: String) {
    switch TerminalChatSnapshot.thinkingCommand(harness: model.snapshot?.harness, argument: argument) {
    case .command(let command)?:
      Task {
        _ = await typeCommand(command)
      }

      if argument.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { onOpenTerminal() }
    case .error(let message)?: app.failure = message
    case nil: break
    }
  }

  private func openModelPicker() {
    let command = TerminalChatSnapshot.modelPickerCommand(harness: model.snapshot?.harness)

    Task {
      _ = await typeCommand(command)
    }

    onOpenTerminal()
  }

  private func selectSession(_ sessionId: String) {
    let snapshot = model.snapshot

    guard snapshot?.sessionId != sessionId else { return }

    // A working agent would take the picker's keys as input.
    guard snapshot?.status != .working else { return }

    guard let command = TerminalChatSnapshot.resumeSessionCommand(harness: snapshot?.harness, sessionId: sessionId)
    else { return openResumePicker() }

    model.selectSession(sessionId)

    Task {
      _ = await typeCommand(command)
    }
  }

  private func openResumePicker() {
    let command = TerminalChatSnapshot.resumePickerCommand(harness: model.snapshot?.harness)

    Task {
      _ = await typeCommand(command)
    }

    onOpenTerminal()
  }

  private func compactSession(_ focus: String) {
    let trimmed = focus.trimmingCharacters(in: .whitespacesAndNewlines)
    let base = TerminalChatSnapshot.compactCommand
    let command = trimmed.isEmpty ? base : "\(base) \(trimmed)"

    Task {
      _ = await typeCommand(command)
    }
  }

  private func typeCommand(_ command: String) async -> Bool {
    await host.session.send(steps: [.paste(command), .key(.enter)])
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

  private var commands: [SlashCommand] {
    let harness = model.snapshot?.harness
    let agent = SlashCommands.agent(
      harness: harness, type: { command in Task { _ = await typeCommand(command) } }, show: onOpenTerminal)
    let thinks =
      TerminalChatSnapshot.thinkingLevels(harness: harness) != nil && !agent.contains { $0.name == "thinking" }

    let skills = menus.skillCommands { command in Task { _ = await typeCommand(command) } }

    return (thinks ? [SlashCommand("thinking", run: setThinking)] : []) + agent + skills
  }

  private func send() {
    let typed = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if SlashCommands.run(typed, in: commands) {
      draft.text = ""

      return
    }

    draft.send(key: draftKey, dictation: dictation, to: host.session, app: app)
  }
}
