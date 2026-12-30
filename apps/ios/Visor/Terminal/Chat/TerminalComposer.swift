import SwiftUI
import VisorKit

struct TerminalComposer: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  let harness: String?
  @State private var draft = TerminalDraftState()
  @State private var menus = TerminalPaneMenus()
  var focused: FocusState<Bool>.Binding

  private var draftKey: String {
    let source: TerminalChatSource =
      switch host.place {
      case .rex(let workspace): .rex(session: workspace.session, block: workspace.block)
      case .shell(let shell, _): .shell(shell?.id ?? "sample")
      }

    return source.draftKey(on: host.client)
  }

  var body: some View {
    @Bindable var draft = draft

    ComposerCard(
      textSource: .binding($draft.text), focused: focused, placeholder: "Write to the terminal",
      mode: .terminal(back: back),
      dictation: host.keyboard.dictation, canSend: draft.canSend, attach: { draft.attaching = true },
      tray: draft.tray(onDismiss: refocus), showDictationAlert: false, send: send
    )
    .terminalMenus(text: $draft.text, commands: commands, pane: pane, menus: menus)
    .padding(.horizontal, 8)
    .padding(.bottom, 4)
    .terminalDrafts(key: draftKey, draft: draft)
    .onAppear { focused.wrappedValue = true }
    .terminalAttachmentPickers(draft: draft, draftKey: draftKey, onDismiss: refocus)
  }

  // The composer shows only while its field has focus, which a sheet over it takes away.
  private func refocus() { focused.wrappedValue = true }

  private func back() {
    if host.keyboard.dictation.active { host.keyboard.dictation.cancel() }

    host.keyboard.composing = false
    host.showKeyboard()
  }

  private var pane: RexWorkspace? {
    if case .rex(let workspace) = host.place { workspace } else { nil }
  }

  private var commands: [SlashCommand] {
    SlashCommands.terminal(harness: harness, skills: menus.skills, app: app) { command in
      Task { _ = await host.session.send(steps: [.paste(command), .key(.enter)]) }
    }
  }

  private func send() {
    if SlashCommands.run(draft.text.trimmingCharacters(in: .whitespacesAndNewlines), in: commands) {
      draft.text = ""

      return
    }

    draft.send(key: draftKey, dictation: host.keyboard.dictation, to: host.session, through: host.client, app: app)
  }
}
