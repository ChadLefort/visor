import SwiftUI
import VisorKit

struct SideChatSheet: View {
  @Environment(ConversationModel.self) private var parentModel
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let question: String
  let parent: Ticket?
  @State private var key: String?

  var body: some View {
    NavigationStack {
      SideChatStart(question: question, parent: parent, margin: Space.xl, key: $key) { key in
        SideChat(key: key, instance: parentModel.instance)
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }

        if let key, parentModel.instance == nil {
          ToolbarItem(placement: .primaryAction) {
            Button("Open as a conversation", systemImage: "arrow.up.left.and.arrow.down.right") {
              dismiss()
              app.path.append(.conversation(key))
            }
          }
        }
      }
    }
    .frame(width: 640, height: 720)
  }
}

private struct SideChat: View {
  @State private var model: ConversationModel
  @State private var draft: ConversationDraft
  @FocusState private var composing: Bool

  init(key: String, instance: LinkMember?) {
    let model = ConversationModel(key: key, instance: instance)
    let draft = ConversationDraft(key: key, instance: instance)

    model.quote = draft.quote
    _model = State(initialValue: model)
    _draft = State(initialValue: draft)
  }

  var body: some View {
    ConversationPane(model: model, draft: draft, composing: $composing)
      .navigationTitle(model.ticket?.summary ?? "Side chat")
  }
}
