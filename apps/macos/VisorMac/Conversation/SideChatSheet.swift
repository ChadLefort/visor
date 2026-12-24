import SwiftUI
import VisorKit

struct SideChatSheet: View {
  @Environment(ConversationModel.self) private var parentModel
  @Environment(AppModel.self) private var app
  private let dismiss = DetailDismiss()
  let question: String
  let parent: Ticket?
  @State private var key: String?

  var body: some View {
    DrawerPage("Side chat", subtitle: String(question.prefix { !$0.isNewline })) {
      if let key, parentModel.instance == nil {
        Button("Open as a conversation", systemImage: "arrow.up.left.and.arrow.down.right") {
          dismiss()
          app.path.append(.conversation(key))
        }
        .buttonStyle(DrawerToolStyle())
        .help("Open the side chat as its own conversation")
      }
    } content: {
      SideChatStart(question: question, parent: parent, key: $key) { key in
        SideChat(key: key, instance: parentModel.instance, session: app.queries)
      }
    }
  }
}

private struct SideChat: View {
  @State private var chat: OpenChat
  @State private var draft: ComposerDraft
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var commit: GitCommitRef?
  @FocusState private var composing: Bool

  init(key: String, instance: LinkMember?, session: QueryStore) {
    _chat = State(initialValue: OpenChat(key: key, instance: instance, session: session))
    _draft = State(initialValue: ComposerDraft(key: DraftStore.chatKey(key, instance: instance?.id)))
  }

  var body: some View {
    ConversationPane(chat: chat, draft: draft, commit: $commit, composing: $composing).keepsTranscripts()
  }
}
