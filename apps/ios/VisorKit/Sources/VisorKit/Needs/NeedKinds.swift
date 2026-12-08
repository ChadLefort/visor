import Foundation

public enum NeedKind: String, Codable, Sendable, CaseIterable {
  case approval, question, review, event, todo, blocked, completed, other
}

extension NeedRow {
  public var need: NeedKind { NeedKind(rawValue: kind) ?? .other }
}

public enum NeedMark: String, Sendable, CaseIterable {
  case github, jira, google, home, calendar, todo, model, server
}
