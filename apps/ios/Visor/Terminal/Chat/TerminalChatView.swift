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
  @State private var dictation = Dictation()
  @State private var pickingSession = false
  @State private var menus = TerminalPaneMenus()
  @FocusState private var composerFocused: Bool

  private var source: TerminalChatSource { .rex(session: workspace.session, block: workspace.block) }

  private var draftKey: String { source.draftKey(on: workspace.client) }

  var body: some View {
    TerminalChatTranscript(
      model: model, assistantName: model.snapshot?.agentName ?? "Agent", onAsk: askAboutTool,
      onSendNow: { await host.session.sendNow() },
      onOpenTerminal: onOpenTerminal, onPickSession: { pickingSession = true }, onTap: { composerFocused = false }
    )
    .safeAreaInset(edge: .bottom) {
      footer
    }
    .screenBackground()
    .environment(\.mediaClient, .resolved(workspace.client))
    .animation(.snappy, value: model.snapshot?.status == .blocked)
    .animation(.snappy, value: model.snapshot?.question?.id)
    .animation(.snappy, value: host.session.problem)
    .terminalDrafts(key: draftKey, draft: draft)
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey)
    .task(id: draftKey) { model.start(client: workspace.client, source: source) }
    .onDisappear { dictation.cancel() }
    .onChange(of: workspace.switching) { _, switching in
      guard switching else { return }

      composerFocused = false
      dictation.cancel()
    }
    .onChange(of: app.wakes) { model.reconnect() }
    .sheet(isPresented: $pickingSession) {
      if let snapshot = model.snapshot {
        TerminalSessionPickerSheet(
          snapshot: snapshot,
          selectedSessionId: model.selectedSessionId,
          onSelectSession: actions.selectSession,
          onOpenResumePicker: actions.openResumePicker)
      }
    }
  }

  private var footer: some View {
    @Bindable var draft = draft
    let working = model.snapshot?.status == .working

    return VStack(spacing: 10) {
      if let problem = host.session.problem {
        TerminalChatProblem(text: problem) { host.session.problem = nil }
          .transition(.move(edge: .bottom).combined(with: .opacity))
      }

      if let question = model.snapshot?.question {
        TerminalChatQuestionPrompt(question: question, sending: model.answeringQuestion == question.id) {
          model.answer(question, $0, in: host.session)
        }
        .transition(.move(edge: .bottom).combined(with: .opacity))
      } else if model.snapshot?.agentId == nil {
        // A subagent's transcript is only read; the session's draft waits for it.
        if let snapshot = model.snapshot, snapshot.status == .blocked {
          TerminalChatBlockedBar(
            approval: snapshot.approval, tool: snapshot.tools.last, answer: actions.answerBlocked,
            onOpenTerminal: onOpenTerminal
          )
          .id(snapshot.promptId)
          .transition(.move(edge: .bottom).combined(with: .opacity))
        }

        ComposerCard(
          text: $draft.text, focused: $composerFocused, placeholder: "Message \(agentName)", mode: .message,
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
        onSelectModel: actions.switchModel,
        onOpenModelPicker: actions.openModelPicker,
        onThinking: actions.setThinking,
        onSelectSession: actions.selectSession,
        onOpenResumePicker: actions.openResumePicker,
        onCompact: actions.compact)
    }
  }

  private var actions: TerminalChatActions {
    TerminalChatActions(app: app, model: model, session: host.session, openTerminal: onOpenTerminal)
  }

  private var agentName: String { model.snapshot?.agentName ?? pane.program ?? "agent" }

  private var commands: [SlashCommand] { actions.commands(skills: menus.skills) }

  private func askAboutTool(_ prompt: String) {
    draft.text = draft.text.isEmpty ? prompt : "\(draft.text)\n\n\(prompt)"
    composerFocused = true
  }

  private func send() {
    let typed = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if SlashCommands.run(typed, in: commands) {
      draft.text = ""

      return
    }

    draft.send(key: draftKey, dictation: dictation, to: host.session, through: workspace.client, app: app)
  }
}

struct TerminalChatProblem: View {
  let text: String
  let dismiss: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.yellow)
      Text(text)
        .foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)

      Button("Dismiss", systemImage: "xmark", action: dismiss)
        .labelStyle(.iconOnly)
        .foregroundStyle(Palette.muted)
        .frame(width: 44, height: 44)
        .contentShape(.rect)
        .hint("Dismiss")
        .padding(.vertical, -10)
        .padding(.trailing, -12)
    }
    .font(.footnote.weight(.medium))
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .controlGlass(in: .rect(cornerRadius: 18), interactive: false)
    .padding(.horizontal, 12)
  }
}
