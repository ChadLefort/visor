import Foundation
import SwiftUI

nonisolated struct ReplyComment: Equatable {
  let conversation: String
  let take: @MainActor @Sendable (String) -> Void

  static func == (left: Self, right: Self) -> Bool { left.conversation == right.conversation }
}

extension EnvironmentValues {
  @Entry var replyComment: ReplyComment? = nil
}

struct SelectableSpec: Equatable {
  let text: NSAttributedString

  static func == (left: Self, right: Self) -> Bool { left.text === right.text }
}
