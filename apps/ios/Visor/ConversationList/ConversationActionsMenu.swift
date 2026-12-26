import SwiftUI
import VisorKit

struct ConversationActionsMenu: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paneCue) private var paneCue
  let item: Ticket
  @Binding var prompt: ConversationPrompt?
  let tucksDetails: Bool
  let toggleProgress: () -> Void
  let openDetails: () -> Void

  var body: some View {
    Menu("Actions", systemImage: "ellipsis") {
      NewPaneButton()
      Section {
        if paneCue != nil { ConversationProgressButton(toggle: toggleProgress) }
        if tucksDetails { ConversationDetailsButton(open: openDetails) }
      }
      ConversationActionItems(item: item) { prompt = $0 }
    }
    .conversationPrompts(item, prompt: $prompt, removed: { dismiss() })
  }
}

struct ConversationProgressButton: View {
  let toggle: () -> Void

  var body: some View {
    Button("Progress", systemImage: "checklist", action: toggle).accessibilityIdentifier("conversation-progress")
  }
}

struct ConversationDetailsButton: View {
  let open: () -> Void

  var body: some View { Button("Details", systemImage: "sidebar.right", action: open) }
}
