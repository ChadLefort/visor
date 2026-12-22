import SwiftUI
import VisorKit

struct ConversationPicker {
  let slots: [BulkSlot]
  let run: @MainActor (BulkAction) -> Void
  let remove: (@MainActor () -> Void)?
}

struct BulkMenuItems: View {
  let picker: ConversationPicker

  var body: some View {
    ForEach(picker.slots) { slot in BulkButton(slot: slot, run: picker.run) }

    if let remove = picker.remove {
      Divider()
      Button("Remove", systemImage: "trash", role: .destructive, action: remove)
    }
  }
}

struct ConversationRowMenu {
  let picked: Set<String>
  let picker: ConversationPicker
  let steps: @MainActor (String) -> [RowStep]
  let tap: @MainActor (String) -> Void
  let open: @MainActor (String) -> Void
}

extension View {
  func opensConversationRow(_ key: String) -> some View {
    modifier(ConversationRowTap(key: key))
  }
}

private struct ConversationRowTap: ViewModifier {
  @Environment(\.conversationRowMenu) private var menu
  let key: String

  func body(content: Content) -> some View {
    content
      .contentShape(.rect)
      .onTapGesture { menu?.tap(key) }
      .accessibilityAction(.default) { menu?.open(key) }
  }
}

extension EnvironmentValues {
  @Entry var conversationRowMenu: ConversationRowMenu?
}
