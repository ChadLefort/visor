import SwiftUI

struct ConversationKeys {
  nonisolated struct Reach: Equatable {
    let conversation: String
    let browser: Bool
    let composer: Bool
  }

  let conversation: String
  let toggleDetails: () -> Void
  let focusComposer: (() -> Void)?
  let dictate: () -> Void
  let toggleChecklist: () -> Void
  let dismissChecklist: () -> Bool
  var toggleBrowser: (() -> Void)?

  var reach: Reach {
    Reach(conversation: conversation, browser: toggleBrowser != nil, composer: focusComposer != nil)
  }
}
