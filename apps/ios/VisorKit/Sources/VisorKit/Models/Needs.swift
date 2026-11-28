import Foundation

/// One row of Needs you as `GET /api/needs` lists it, with the server's own wording and actions, so
/// the app carries none of the rules that make it.
public struct NeedRow: Decodable, Sendable, Hashable, Identifiable {
  public struct Action: Decodable, Sendable, Hashable {
    public static var approve: String { Contract.shared.needActions.ids.approve }
    public static var snooze: String { Contract.shared.needActions.ids.snooze }
    public static var done: String { Contract.shared.needActions.ids.done }
    public static var dismiss: String { Contract.shared.needActions.ids.dismiss }
    public static var snoozeLength: TimeInterval { TimeInterval(Contract.shared.needActions.snoozeSeconds) }

    public let id: String
    public let label: String
    public let primary: Bool?
    /// A reply's whole answer, sent as the owner's message.
    public let answer: String?
    /// What a dismiss stores, passed back as the server made it.
    public let dismissal: JSONValue?
    /// The stage an approve starts, which the approval names back so a later one isn't started.
    public let stage: String?

    public var isReply: Bool { id.hasPrefix(Contract.shared.needActions.ids.reply) }
  }

  public let id: String
  /// approval, question, review, event, todo, blocked or other.
  public let kind: String
  public let title: String
  public let ref: String?
  public let detail: String
  public let at: String?
  public let conversation: String?
  /// The page anything else opens, as the web names it, like `/github/<owner>/<repo>/pull/<number>`.
  public let page: String?
  /// The linked instance it waits on, or that listed it.
  public let instance: LinkMember?
  public let linkedKey: String?
  public let overdue: Bool?
  public let actions: [Action]

  public var primary: Action? { actions.first { $0.primary == true } }

  public var subtitle: String { [ref, detail].compactMap { $0 }.joined(separator: " · ") }

  /// The action that starts the stage its conversation waits on, which says the stage.
  public var approval: Action? { actions.first { $0.id == Action.approve } }

  /// Where the row opens on the Visor that listed it: its conversation, or the page it names, like
  /// a pull request or a Jira issue; nil for a page the app doesn't have.
  public var link: DeepLink? {
    if let conversation { return .chat(conversation) }

    return page.flatMap(DeepLink.fromPath)
  }

  /// Where the row opens directly on this Visor from a widget or Siri; nil for a linked instance's
  /// row, which must open through the app so it can switch instances first.
  public var localLink: DeepLink? { instance == nil ? link : nil }
}

/// The ids of a Needs you row's actions and how long its Snooze lasts, as the server has them.
struct NeedActions: Decodable, Sendable {
  struct Ids: Decodable, Sendable {
    let approve: String
    let reply: String
    let snooze: String
    let done: String
    let dismiss: String
  }

  let ids: Ids
  let snoozeSeconds: Int
}

public struct Needs: Decodable, Sendable, Hashable {
  public let rows: [NeedRow]
  public let loading: Bool

  public init(rows: [NeedRow] = [], loading: Bool = false) {
    self.rows = rows
    self.loading = loading
  }

  /// Needs you from an event of its stream, which carries the whole of it; nil for any other event.
  public init?(_ event: ServerSentEvent) throws {
    guard event.kind == .needs else { return nil }

    self = try JSONDecoder().decode(Needs.self, from: Data(event.data.utf8))
  }
}
