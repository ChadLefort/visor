import Foundation

public struct CodeConversation: Codable, Sendable, Hashable, Identifiable {
  public let key: String
  public let summary: String

  public var id: String { key }

  public init(key: String, summary: String) {
    self.key = key
    self.summary = summary
  }
}

public struct CodeThread: Decodable, Sendable, Hashable, Identifiable {
  public struct Reply: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let by: String
    public let text: String
    public let at: String

    public var fromAgent: Bool { by == "agent" }
  }

  public struct Resolved: Decodable, Sendable, Hashable {
    public let reason: String?
    public let at: String
  }

  public struct Spot: Decodable, Sendable, Hashable {
    public let side: GithubReviewComment.Side
    public let line: Int

    public func sits(on line: PatchFile.Line) -> Bool {
      let place = GithubReviewComment.place(of: line)

      return place?.side == side && place?.line == self.line
    }
  }

  public let id: String
  public let by: String
  public let path: String
  public let first: Int
  public let last: Int
  public let whole: Bool?
  /// Where it is, as the web names it: `src/app.ts`, `src/app.ts:4` or `src/app.ts:4-6`.
  public let label: String
  public let text: String
  /// The lines it's about, as they read when it was written. The agent's don't carry them.
  public let quote: String
  public let at: String?
  public let conversation: CodeConversation?
  public let resolved: Resolved?
  public let replies: [Reply]
  public let replyable: Bool
  public let spot: Spot?

  public var fromAgent: Bool { by == "agent" }
  public var isResolved: Bool { resolved != nil }
  public var count: Int { 1 + replies.count }

  public var canResolve: Bool { fromAgent && !isResolved && conversation != nil }

  public var summary: String {
    let who = fromAgent ? "Visor" : "You"
    let replies = replies.isEmpty ? "" : replies.count == 1 ? ", 1 reply" : ", \(replies.count) replies"

    return isResolved ? "\(who)\(replies), resolved" : "\(who)\(replies)"
  }
}

extension [CodeThread] {
  public func ordered() -> [CodeThread] {
    sorted { ($0.path, $0.first, $0.at ?? "") < ($1.path, $1.first, $1.at ?? "") }
  }

  public var open: Int { count(where: { !$0.isResolved }) }
}

public struct CodeCommentReport: Decodable, Sendable {
  public let folder: String
  public let path: String?
  public let threads: [CodeThread]
  public let conversations: [CodeConversation]?
}

public struct CodeCommentRequest: Decodable, Sendable, Hashable, Identifiable {
  public let draft: CodeCommentDraft
  public let label: String
  public let conversations: [CodeConversation]

  public var id: String { draft.id }
}

public struct CodeCommentDraft: Codable, Sendable, Hashable, Identifiable {
  public let folder: String
  public let path: String
  public let first: Int
  public let last: Int
  public let text: String
  public let note: String
  public let whole: Bool?
  /// On a diff: the comparison it was written in, and that again when it's on the old side.
  public let oldSide: String?
  public let scope: String?

  public init?(on line: PatchFile.Line, of path: String, in folder: String, comparing scope: String) {
    guard let place = GithubReviewComment.place(of: line) else { return nil }

    self.folder = folder
    self.path = path
    first = place.line
    last = place.line
    text = line.text
    note = ""
    whole = nil
    oldSide = place.side == .old ? scope : nil
    self.scope = scope
  }

  public var isOnDiff: Bool { scope != nil }

  public var spot: CodeThread.Spot { .init(side: oldSide == nil ? .new : .old, line: last) }

  public var id: String { "\(path):\(first)-\(last)\(oldSide == nil ? "" : " old")" }
}
