import Foundation

public struct JiraInterval: Decodable, Sendable {
  public let defaultMs: Int
  public let minMs: Int
  public let maxMs: Int

  public static var server: JiraInterval { Contract.shared.jiraInterval }

  public var minutes: ClosedRange<Int> { max(1, minMs / 60_000)...(maxMs / 60_000) }

  public static func label(ms: Int) -> String {
    ms.isMultiple(of: 60_000) ? "\(ms / 60_000) min" : "\(ms / 1000) sec"
  }
}

public enum JiraKey {
  public static func matches(_ text: String) -> Bool {
    Contract.regex(Contract.shared.jiraKey).map { text.wholeMatch(of: $0) != nil } ?? false
  }
}
