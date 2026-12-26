import SwiftUI
import VisorKit

struct ConversationActionsMenu: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paneCue) private var paneCue
  let item: Ticket
  @Binding var prompt: ConversationPrompt?
  let tucked: [ConversationTab]
  let toggleProgress: () -> Void
  let openPanel: (ConversationTab) -> Void

  var body: some View {
    Menu("Actions", systemImage: "ellipsis") {
      NewPaneButton()
      Section {
        if paneCue != nil { ConversationProgressButton(toggle: toggleProgress) }
        ForEach(tucked, id: \.self) { ConversationPanelButton(tab: $0, open: openPanel) }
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

struct ConversationPanelButton: View {
  let tab: ConversationTab
  let open: (ConversationTab) -> Void

  var body: some View {
    if tab == .changes {
      Button("Git", systemImage: "arrow.triangle.branch") { open(.changes) }
    } else {
      Button("Details", systemImage: "sidebar.right") { open(.details) }
    }
  }
}
