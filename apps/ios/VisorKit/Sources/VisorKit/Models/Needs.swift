import Foundation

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
    public let answer: String?
    /// What a dismiss stores, passed back as the server made it.
    public let dismissal: JSONValue?
    /// The stage an approve starts, which the approval names back so a later one isn't started.
    public let stage: String?

    public var isReply: Bool { id.hasPrefix(Contract.shared.needActions.ids.reply) }
  }

  public let id: String
  public let kind: String
  public let title: String
  public let ref: String?
  public let detail: String
  public let at: String?
  public let conversation: String?
  /// The page anything else opens, as the web names it, like `/github/<owner>/<repo>/pull/<number>`.
  public let page: String?
  public let instance: LinkMember?
  public let linkedKey: String?
  public let overdue: Bool?
  public let actions: [Action]

  public var primary: Action? { actions.first { $0.primary == true } }

  public var subtitle: String { [ref, detail].compactMap { $0 }.joined(separator: " · ") }

  public var approval: Action? { actions.first { $0.id == Action.approve } }

  public var link: DeepLink? {
    if let conversation { return .chat(conversation) }

    return page.flatMap(DeepLink.fromPath)
  }

  /// Where the row opens directly on this Visor from a widget or Siri; nil for a linked instance's
  /// row, which must open through the app so it can switch instances first.
  public var localLink: DeepLink? { instance == nil ? link : nil }
}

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

  public init?(_ event: ServerSentEvent) throws {
    guard event.kind == .needs else { return nil }

    self = try JSONDecoder().decode(Needs.self, from: Data(event.data.utf8))
  }
}
