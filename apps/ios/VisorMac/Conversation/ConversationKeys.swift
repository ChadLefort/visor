import SwiftUI

struct ConversationKeys {
  let toggleDetails: () -> Void
  let focusComposer: () -> Void
}

extension FocusedValues {
  @Entry var conversationKeys: ConversationKeys?
}
