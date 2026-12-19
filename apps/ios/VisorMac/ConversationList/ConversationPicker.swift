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
}

extension EnvironmentValues {
  @Entry var conversationRowMenu: ConversationRowMenu?
}
