import SwiftUI
import VisorKit

struct TerminalPaneChat: View {
  let terminal: TerminalPaneModel
  let session: TerminalSession
  let client: VisorClient
  let source: TerminalChatSource
  let active: Bool
  let onFocus: (() -> Void)?
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @State private var draft = TerminalDraftState()
  @State private var dictation = Dictation()
  @State private var menus = TerminalPaneMenus()
  @State private var mentions = MentionSearch()
  @State private var hold = ComposerHold()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var openChip: TerminalChatChip?
  @State private var typing = false
  @State private var focusRequest = 0
  @State private var blurRequest = 0
  @State private var greeted = false
  @State private var messageWidth: CGFloat?
  @FocusState private var composing: Bool

  private var model: TerminalChatModel { terminal.chat }

  private var draftKey: String { source.draftKey(on: client) }

  private var actions: TerminalChatActions {
    TerminalChatActions(app: app, model: model, session: session) { terminal.showTerminal() }
  }

  private var agentName: String { model.snapshot?.agentName ?? terminal.harness?.name ?? "Agent" }

  var body: some View {
    TerminalChatTranscript(
      model: model, assistantName: agentName, onAsk: ask, onSendNow: { await session.sendNow() },
      onOpenTerminal: { terminal.showTerminal() }, onPickSession: { openChip = .session },
      onTap: {
        blurRequest += 1
        onFocus?()
      }
    )
    .safeAreaInset(edge: .bottom) { footer }
    .hostsDrawers()
    .animation(DeskMotion.enter, value: model.snapshot?.status == .blocked)
    .animation(DeskMotion.enter, value: model.snapshot?.question?.id)
    .environment(\.mediaClient, .resolved(client))
    .environment(\.ownerMessageWidth, messageWidth)
    .onGeometryChange(for: CGFloat?.self) {
      [widening = ReadingColumn.widening(focusing: keyboard.focusing), side = ReadingColumn.side] in
      let column = ReadingColumn.width(in: max($0.size.width - side * 2, 0), widening: widening)

      return widening > 0 ? nil : CGFloat(OwnerMessageWidth.shared.width(in: column))
    } action: {
      messageWidth = $0
    }
    .terminalDrafts(key: draftKey, draft: draft)
    .task(id: draftKey) { model.start(client: client, source: source) }
    .task(id: draftKey) { await menus.load(client, source) }
    .task(id: MentionSearch.query(in: draft.text)) {
      if let directory = menus.directory, let query = MentionSearch.query(in: draft.text) {
        await mentions.files(query, client: client, directory: directory)
      }
    }
    .onChange(of: active, initial: true) {
      guard active, !greeted else { return }

      greeted = true
      focusRequest += 1
    }
    .onChange(of: typing) { if typing { onFocus?() } }
    .onChange(of: app.wakes) { model.reconnect() }
    .onAppear { hold.release = { refocus in if refocus { focusRequest += 1 } } }
    .onDisappear { dictation.cancel() }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("\(agentName) chat")
  }

  private var footer: some View {
    VStack(spacing: Space.sm) {
      if let question = model.snapshot?.question {
        TerminalChatQuestionPrompt(question: question, sending: model.answeringQuestion == question.id) {
          model.answer(question, $0, in: session)
        }
        .transition(.opacity)
      } else if model.snapshot?.agentId == nil {
        // oxlint-disable-next-line visor/comments -- agent CLIs take no message for a subagent
        // A subagent's transcript is only read; the session's draft waits for it.
        if let snapshot = model.snapshot, snapshot.status == .blocked {
          TerminalChatBlockedBar(
            tool: snapshot.tools.last, answer: actions.answerBlocked, onOpenTerminal: { terminal.showTerminal() }
          )
          .id(snapshot.promptId)
          .transition(.opacity)
        }

        composer
      }
    }
    .composerControls()
    .composerColumn()
    .environment(\.composerHold, hold)
  }

  private var composer: some View {
    @Bindable var draft = draft

    return ComposerCard(
      text: $draft.text, focused: $composing, placeholder: "Message \(agentName)", dictation: dictation,
      canSend: draft.canSend, working: model.snapshot?.status == .working, attach: { draft.attaching = true },
      tray: draft.tray(), chips: chips, send: send, stop: { model.interrupt(session: session) },
      macFocused: $typing, focusRequest: focusRequest, blurRequest: blurRequest, removeLastClip: removeLastClip
    )
    .composerMenus(
      ComposerMenus(
        text: $draft.text, commands: actions.commands(skills: menus.skills),
        mentions: menus.directory == nil ? nil : mentions, focused: typing)
    )
    .composerPlace("terminal")
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey) { focusRequest += 1 }
  }

  @ViewBuilder private var chips: some View {
    if let snapshot = model.snapshot, snapshot.harness != nil {
      TerminalChatChips(
        snapshot: snapshot, selectedSessionId: model.selectedSessionId, actions: actions, open: $openChip)
    }
  }

  private func ask(_ prompt: String) {
    draft.text = draft.text.isEmpty ? prompt : "\(draft.text)\n\n\(prompt)"
    focusRequest += 1
  }

  private func removeLastClip() -> Bool { draft.attachments.popLast() != nil }

  private func send() {
    let typed = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if SlashCommands.run(typed, in: actions.commands(skills: menus.skills)) {
      draft.text = ""

      return
    }

    draft.send(key: draftKey, dictation: dictation, to: session, through: client, app: app)
  }
}
