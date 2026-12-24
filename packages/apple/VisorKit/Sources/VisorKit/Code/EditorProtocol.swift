import Foundation

public enum EditorMessage: Decodable, Sendable {
  case ready
  case selection(Bool)
  case dialog(Bool)
  case comments(CodeCommentReport)
  case compose(CodeCommentRequest)
  case open([String])
  case snippet(CodeSnippet)
  case reveal(CodeReveal)
  case tabs(EditorTabsReport)
  case changes(DiffChangesReport)
  case commit(GitCommitReport)
  case gitFile(GitFileReport)
  case review(drafts: Int)
  case unavailable(EditorUnavailable)
  case history(EditorHistory)
  case log(String)
  case key(String)

  private enum Keys: String, CodingKey { case type, selected, open, ids, text, drafts, action }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)

    switch try container.decode(String.self, forKey: .type) {
    case "ready": self = .ready
    case "selection": self = .selection(try container.decode(Bool.self, forKey: .selected))
    case "dialog": self = .dialog(try container.decode(Bool.self, forKey: .open))
    case "comments": self = .comments(try CodeCommentReport(from: decoder))
    case "compose": self = .compose(try CodeCommentRequest(from: decoder))
    case "open": self = .open(try container.decode([String].self, forKey: .ids))
    case "snippet": self = .snippet(try CodeSnippet(from: decoder))
    case "reveal": self = .reveal(try CodeReveal(from: decoder))
    case "tabs": self = .tabs(try EditorTabsReport(from: decoder))
    case "changes": self = .changes(try DiffChangesReport(from: decoder))
    case "commit": self = .commit(try GitCommitReport(from: decoder))
    case "gitFile": self = .gitFile(try GitFileReport(from: decoder))
    case "review": self = .review(drafts: try container.decode(Int.self, forKey: .drafts))
    case "unavailable": self = .unavailable(try EditorUnavailable(from: decoder))
    case "history": self = .history(try EditorHistory(from: decoder))
    case "log": self = .log(try container.decode(String.self, forKey: .text))
    case "key": self = .key(try container.decode(String.self, forKey: .action))
    case let type:
      throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "No message \(type)")
    }
  }

  public init(body: Any) throws {
    guard JSONSerialization.isValidJSONObject(body) else {
      throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Not a JSON object"))
    }

    self = try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: body))
  }
}

public struct EditorUnavailable: Decodable, Sendable, Hashable {
  public let folder: String
  public let path: String
  public let reason: String
}

/// Whether the page has a file to go back or forward to.
public struct EditorHistory: Decodable, Sendable, Hashable {
  public let folder: String
  public let back: Bool
  public let forward: Bool
}

public enum EditorMethod: String, CaseIterable, Sendable {
  case message, sent, dismiss, refresh, reveal, openTab, closeTab, closeOtherTabs, openFolder, showFile, scope, run,
    side, layout, theme, scroll, scrollsSideways
  case readEdits, takeEdits, leaveTab
  case addToReview, sendReview
}

public enum EditorCommand: String, CaseIterable, Sendable {
  case comment = "comment-lines"
  case commentFile = "comment-file"
  case explain = "explain-this"
  case fix = "fix-this"
  case definition = "go-to-definition"
  case findFiles = "find-files"
  case search = "search-code"
  case save = "save-file"
  case replace = "replace-code"
  case nextTab = "next-tab"
  case previousTab = "previous-tab"
  case fileBack = "file-back"
  case fileForward = "file-forward"
}
