import SwiftUI
import VisorKit

struct SideChatSheet: View {
  @Environment(ConversationModel.self) private var parentModel
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let question: String
  let parent: Ticket?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var key: String?

  var body: some View {
    NavigationStack {
      SideChatStart(question: question, parent: parent, margin: 16, key: $key) { key in
        ConversationView(key: key, instance: parentModel.instance)
      }
      .screenBackground()
    }
    .drawer()
    .onChange(of: app.mascot != nil) { _, open in if open { dismiss() } }
  }
}
