import Foundation

/// One row of Needs you as `GET /api/needs` lists it, with the server's own wording and actions, so
/// the app carries none of the rules that make it.
public struct NeedRow: Decodable, Sendable, Hashable, Identifiable {
  public struct Action: Decodable, Sendable, Hashable {
    public static let approve = "approve"

    /// `approve`, `reply:<n>`, `snooze`, `done` or `dismiss`.
    public let id: String
    public let label: String
    public let primary: Bool?
    /// A reply's whole answer, sent as the owner's message.
    public let answer: String?
    /// What a dismiss stores, passed back as the server made it.
    public let dismissal: JSONValue?
  }

  public struct Instance: Decodable, Sendable, Hashable {
    public let url: String
    public let name: String
  }

  public let id: String
  /// approval, question, review, event, todo, blocked or other.
  public let kind: String
  public let title: String
  public let ref: String?
  public let detail: String
  public let at: String?
  public let conversation: String?
  public let instance: Instance?
  public let actions: [Action]

  public var primary: Action? { actions.first { $0.primary == true } }

  /// The action that starts the stage its conversation waits on, which says the stage.
  public var approval: Action? { actions.first { $0.id == Action.approve } }

  /// Where the row opens on the Visor that listed it: its conversation, or the calendar or todos for
  /// a meeting or a todo; nil for anything else.
  public var link: DeepLink? {
    if let conversation { return .chat(conversation) }

    return switch need {
    case .event: .calendar
    case .todo: .todos
    default: nil
    }
  }
}

public struct Needs: Decodable, Sendable, Hashable {
  public let rows: [NeedRow]
  public let loading: Bool

  public init(rows: [NeedRow] = [], loading: Bool = false) {
    self.rows = rows
    self.loading = loading
  }
}
