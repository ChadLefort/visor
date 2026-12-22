import SwiftUI
import VisorKit

struct Folds: DynamicProperty {
  static let pinned = "pinned"
  static let needs = "needs"
  static let snoozed = "snoozed"
  static let needsShown = 6

  @AppStorage("foldedSections") private var keys = ""

  func contains(_ key: String) -> Bool { folded.contains(key) }

  func toggle(_ key: String) {
    withAnimation(.snappy) {
      keys = (folded.contains(key) ? folded.subtracting([key]) : folded.union([key])).sorted().joined(separator: "\n")
    }
  }

  func needs(_ items: [Ticket], showAll: Bool) -> [Ticket] {
    contains(Self.needs) ? [] : showAll ? items : Array(items.prefix(Self.needsShown))
  }

  private var folded: Set<String> { Set(keys.split(separator: "\n").map(String.init)) }
}
