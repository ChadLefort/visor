import SwiftUI
import VisorKit

@MainActor
@Observable
final class TerminalPaneMenus {
  private(set) var directory: String?
  private(set) var skills: [TerminalMenuItem] = []

  func load(_ pane: RexWorkspace?) async {
    guard let pane else { return }

    let found = try? await RexConnection.composer(pane.client, session: pane.session, block: pane.block)

    directory = found?.folder
    skills = found?.skills ?? []
  }
}

private struct TerminalMenus: ViewModifier {
  @Binding var text: String
  let commands: [SlashCommand]
  let pane: RexWorkspace?
  let menus: TerminalPaneMenus
  @State private var mentions = MentionSearch()

  func body(content: Content) -> some View {
    VStack(spacing: 8) {
      ComposerMenus(text: $text, commands: commands, mentions: menus.directory == nil ? nil : mentions)

      content
    }
    .task(id: pane.map { "\($0.session) \($0.block)" }) { await menus.load(pane) }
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
