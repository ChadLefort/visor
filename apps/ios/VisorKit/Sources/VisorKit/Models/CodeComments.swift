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

/// A comment thread on a file in the editor, as its page reports it (`code/phone-comments.ts`):
/// one the owner sent, or one the agent left, with what's been said under it since.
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
  public let text: String
  /// The lines it's about, as they read when it was written. The agent's don't carry them.
  public let quote: String
  public let at: String?
  public let conversation: CodeConversation?
  public let resolved: Resolved?
  public let replies: [Reply]

  public var fromAgent: Bool { by == "agent" }
  public var isResolved: Bool { resolved != nil }
  /// The comment and its replies.
  public var count: Int { 1 + replies.count }

  /// Where it is, as the web names it: `src/app.ts`, `src/app.ts:4` or `src/app.ts:4-6`.
  public var label: String {
    if whole == true { return path }

    return first == last ? "\(path):\(first)" : "\(path):\(first)-\(last)"
  }

  /// Whether the owner can answer, as the web's `takesReply`: it's open, has a conversation to
  /// answer in, and it's the agent's or the agent has answered it.
  public var takesReply: Bool {
    conversation != nil && !isResolved && (fromAgent || replies.contains(where: \.fromAgent))
  }

  /// The agent's can be resolved; the owner's are the agent's to resolve.
  public var canResolve: Bool { fromAgent && !isResolved && conversation != nil }
}

extension [CodeThread] {
  /// Down the file: by the line each starts on, then the oldest first.
  public func ordered() -> [CodeThread] {
    sorted { ($0.first, $0.at ?? "") < ($1.first, $1.at ?? "") }
  }

  /// How many are still open.
  public var open: Int { count(where: { !$0.isResolved }) }
}

/// What the editor's page says about comments on the open file.
public struct CodeCommentReport: Decodable, Sendable {
  public let folder: String
  public let path: String
  public let threads: [CodeThread]
}

/// The page asking the app to write a comment: the lines, and the folder's conversations to send it
/// to, the one to ask first leading.
public struct CodeCommentRequest: Decodable, Sendable, Hashable, Identifiable {
  public let draft: CodeCommentDraft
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

  public var id: String { "\(path):\(first)-\(last)" }

  public var label: String {
    if whole == true { return path }

    return first == last ? "\(path):\(first)" : "\(path):\(first)-\(last)"
  }
}
