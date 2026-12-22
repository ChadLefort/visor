import SwiftUI
import VisorKit

enum ConversationTab: String, CaseIterable {
  case details, changes, history

  static let storageKey = "conversation.panel.tab"

  func opening(over stored: String) -> ConversationTab {
    let current = ConversationTab(rawValue: stored) ?? .details

    return self != .details && current != .details ? current : self
  }

  var title: String {
    switch self {
    case .details: "Details"
    case .changes: "Changes"
    case .history: "History"
    }
  }
}
