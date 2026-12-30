import SwiftUI
import VisorKit

private struct TerminalMenus: ViewModifier {
  @Binding var text: String
  let commands: [SlashCommand]
  let pane: RexWorkspace?
  let menus: TerminalPaneMenus
  @State private var mentions = MentionSearch()

  func body(content: Content) -> some View {
    VStack(spacing: 8) {
      ComposerMenus(textSource: .binding($text), commands: commands, mentions: menus.directory == nil ? nil : mentions)

      content
    }
    .task(id: pane.map { "\($0.session) \($0.block)" }) {
      if let pane { await menus.load(pane.client, .rex(session: pane.session, block: pane.block)) }
    }
    .task(id: MentionSearch.query(in: text)) {
      if let pane, let directory = menus.directory, let query = MentionSearch.query(in: text) {
        await mentions.files(query, client: pane.client, directory: directory)
      }
    }
  }
}

extension View {
  func terminalMenus(
    text: Binding<String>, commands: [SlashCommand], pane: RexWorkspace?, menus: TerminalPaneMenus
  ) -> some View {
    modifier(TerminalMenus(text: text, commands: commands, pane: pane, menus: menus))
  }
}
