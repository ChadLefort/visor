import SwiftUI
import VisorKit

struct ConversationActionsMenu: View {
  @Environment(\.dismiss) private var dismiss
  let item: Ticket
  @Binding var prompt: ConversationPrompt?

  var body: some View {
    Menu("Actions", systemImage: "ellipsis") {
      ConversationActionItems(item: item) { prompt = $0 }
    }
    .conversationPrompts(item, prompt: $prompt, removed: { dismiss() })
  }
}
