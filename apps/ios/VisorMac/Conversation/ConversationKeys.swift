import SwiftUI

struct ConversationKeys {
  nonisolated struct Reach: Equatable {
    let conversation: String
    let git: Bool
    let browser: Bool
  }

  let conversation: String
  let toggleDetails: () -> Void
  let focusComposer: () -> Void
  let toggleChecklist: () -> Void
  let dismissChecklist: () -> Bool
  var toggleChanges: (() -> Void)?
  var showGit: ((ConversationTab) -> Void)?
  var toggleBrowser: (() -> Void)?

  var reach: Reach { Reach(conversation: conversation, git: showGit != nil, browser: toggleBrowser != nil) }
}
