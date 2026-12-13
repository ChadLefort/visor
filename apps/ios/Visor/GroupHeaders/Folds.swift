import SwiftUI

struct Folds: DynamicProperty {
  static let pinned = "pinned"
  static let needs = "needs"
  static let snoozed = "snoozed"

  @AppStorage("foldedSections") private var keys = ""

  func contains(_ key: String) -> Bool { folded.contains(key) }

  func toggle(_ key: String) {
    withAnimation(.snappy) {
      keys = (folded.contains(key) ? folded.subtracting([key]) : folded.union([key])).sorted().joined(separator: "\n")
    }
  }

  private var folded: Set<String> { Set(keys.split(separator: "\n").map(String.init)) }
}
