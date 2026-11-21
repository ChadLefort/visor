import Foundation

/// What the running item's Live Activity says it's doing, as the server's pushes name it in
/// `activityContent` (`apps/app/src/server/push/activities.ts`). `done` ends the activity. It's
/// Encodable too, since ActivityKit needs the activity's content state Codable.
public enum ActivityStatus: OpenEnum, Encodable, Sendable, Hashable {
  case running, approval, blocked, question, done
  case other(String)

  public init(_ ticket: Ticket) {
    switch ticket.status {
    case .running: self = .running
    case .approval: self = .approval
    case .blocked: self = .blocked
    default: self = ticket.question != nil ? .question : .done
    }
  }

  public init?(rawValue: String) {
    switch rawValue {
    case "running": self = .running
    case "approval": self = .approval
    case "blocked": self = .blocked
    case "question": self = .question
    case "done": self = .done
    default: return nil
    }
  }

  public init(unknown: String) { self = .other(unknown) }

  public var rawValue: String {
    switch self {
    case .running: "running"
    case .approval: "approval"
    case .blocked: "blocked"
    case .question: "question"
    case .done: "done"
    case .other(let raw): raw
    }
  }
}

extension Ticket {
  /// The line under a Live Activity: what the agent needs, or what it's doing. ActivityKit refuses
  /// content over 4 KB, so it's clipped as the server clips its pushes.
  public var activityDetail: String {
    let detail = blocker ?? question ?? statusLine

    return detail.count > 300 ? detail.prefix(299) + "…" : detail
  }
}
