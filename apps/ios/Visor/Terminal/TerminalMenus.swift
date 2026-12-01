import SwiftUI
import VisorKit

private struct TerminalMenus: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var text: String
  let commands: [SlashCommand]
  let pane: RexWorkspace?
  @State private var folder: String?
  @State private var mentions = MentionSearch()

  func body(content: Content) -> some View {
    VStack(spacing: 8) {
      if let matches = SlashCommands.matching(text, in: commands), !matches.isEmpty {
        SlashPanel(commands: matches) { command in
          if command.argument == nil {
            command.run("")
            text = ""
          } else {
            text = "/\(command.name) "
          }
        }
      } else if folder != nil, let query = MentionSearch.query(in: text) {
        MentionPanel(search: mentions) { token in
          text = MentionSearch.replacing(query: query, in: text, with: token)
        }
      }

      content
    }
    .task(id: pane.map { "\($0.session) \($0.block)" }) {
      guard let pane, let client = app.client else { return }

      folder = try? await RexConnection.folder(client, session: pane.session, block: pane.block)
    }
    .task(id: MentionSearch.query(in: text)) {
      if let folder, let query = MentionSearch.query(in: text) {
        await mentions.files(query, client: app.client, folder: folder)
      }
    }
  }
}

extension View {
  func terminalMenus(text: Binding<String>, commands: [SlashCommand], pane: RexWorkspace?) -> some View {
    modifier(TerminalMenus(text: text, commands: commands, pane: pane))
  }
}
