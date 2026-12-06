import SwiftUI
import VisorKit

@MainActor
@Observable
final class TerminalPaneMenus {
  private(set) var directory: String?
  private(set) var skills: [TerminalMenuItem] = []

  func load(_ pane: RexWorkspace?, client: VisorClient?) async {
    guard let pane, pane.list.hostID == nil, let client else { return }

    let found = try? await RexConnection.composer(client, session: pane.session, block: pane.block)

    directory = found?.folder
    skills = found?.skills ?? []
  }
}

private struct TerminalMenus: ViewModifier {
  @Environment(AppModel.self) private var app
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
    .task(id: pane.map { "\($0.session) \($0.block)" }) { await menus.load(pane, client: app.client) }
    .task(id: MentionSearch.query(in: text)) {
      if let directory = menus.directory, let query = MentionSearch.query(in: text) {
        await mentions.files(query, client: app.client, directory: directory)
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
