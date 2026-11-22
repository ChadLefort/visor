import Foundation

/// A conversation a code comment went to or came from, or one to send a new comment to.
public struct CodeConversation: Codable, Sendable, Hashable, Identifiable {
  public let key: String
  public let summary: String

  public var id: String { key }

  public init(key: String, summary: String) {
    self.key = key
    self.summary = summary
  }
}

/// A comment thread in the editor or a diff, as its page reports it (`code/phone-comments.ts`):
/// one the owner sent, or one the agent left, with what's been said under it since. The page names
/// it and says whether the owner can answer in it.
public struct CodeThread: Decodable, Sendable, Hashable, Identifiable {
  public struct Reply: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    /// `agent` or `owner`.
    public let by: String
    public let text: String
    public let at: String

    public var fromAgent: Bool { by == "agent" }
  }

  public struct Resolved: Decodable, Sendable, Hashable {
    public let reason: String?
    public let at: String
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

  public var fromAgent: Bool { by == "agent" }
  public var isResolved: Bool { resolved != nil }
  /// The comment and its replies.
  public var count: Int { 1 + replies.count }

  /// The agent's can be resolved; the owner's are the agent's to resolve.
  public var canResolve: Bool { fromAgent && !isResolved && conversation != nil }
}

extension [CodeThread] {
  /// File by file, then down each: by the line each starts on, then the oldest first.
  public func ordered() -> [CodeThread] {
    sorted { ($0.path, $0.first, $0.at ?? "") < ($1.path, $1.first, $1.at ?? "") }
  }

  /// How many are still open.
  public var open: Int { count(where: { !$0.isResolved }) }
}

/// What the editor's page says about comments on the open file, or a diff's about those on its lines,
/// with every sent comment in its folder for the app to keep, since the page's storage goes with its
/// screen.
public struct CodeCommentReport: Decodable, Sendable {
  public let folder: String
  /// The open file, in the editor.
  public let path: String?
  public let threads: [CodeThread]
  public let kept: JSONValue
}

/// The page asking the app to write a comment: the lines, and the folder's conversations to send it
/// to, the one to ask first leading.
public struct CodeCommentRequest: Decodable, Sendable, Hashable, Identifiable {
  public let draft: CodeCommentDraft
  /// The lines, as the web names them.
  public let label: String
  public let conversations: [CodeConversation]

  public var id: String { draft.id }
}

/// Lines to write a comment on, which the page hands the app in place of its own box.
public struct CodeCommentDraft: Codable, Sendable, Hashable, Identifiable {
  public let folder: String
  public let path: String
  public let first: Int
  public let last: Int
  /// The lines as they read now, empty for the whole file.
  public let text: String
  /// What's already written, like a question with nowhere to go yet.
  public let note: String
  public let whole: Bool?
  /// On a diff: the comparison it was written in, and that again when it's on the old side.
  public let oldSide: String?
  public let scope: String?

  public var id: String { "\(path):\(first)-\(last)\(oldSide == nil ? "" : " old")" }
}
