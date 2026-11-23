import Foundation

/// What the editor's or a diff's page tells the app while the app hosts it, by the `type` each
/// message carries (`code/phone-protocol.ts`, whose fixture the tests decode).
public enum EditorMessage: Decodable, Sendable {
  case ready
  case selection(Bool)
  case comments(CodeCommentReport)
  case compose(CodeCommentRequest)
  /// A marker was tapped: the threads that start on its line.
  case open([String])
  case tabs(EditorTabsReport)
  case changes(DiffChangesReport)
  /// A commit page's files.
  case commit(GitCommitReport)
  /// A file's diff page: its side and how many hunks it shows.
  case gitFile(GitFileReport)
  /// How many review comments a diff holds unsent.
  case review(drafts: Int)
  /// The page's errors, which debug builds post for tours to read.
  case log(String)

  private enum Keys: String, CodingKey { case type, selected, ids, text, drafts }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)

    switch try container.decode(String.self, forKey: .type) {
    case "ready": self = .ready
    case "selection": self = .selection(try container.decode(Bool.self, forKey: .selected))
    case "comments": self = .comments(try CodeCommentReport(from: decoder))
    case "compose": self = .compose(try CodeCommentRequest(from: decoder))
    case "open": self = .open(try container.decode([String].self, forKey: .ids))
    case "tabs": self = .tabs(try EditorTabsReport(from: decoder))
    case "changes": self = .changes(try DiffChangesReport(from: decoder))
    case "commit": self = .commit(try GitCommitReport(from: decoder))
    case "gitFile": self = .gitFile(try GitFileReport(from: decoder))
    case "review": self = .review(drafts: try container.decode(Int.self, forKey: .drafts))
    case "log": self = .log(try container.decode(String.self, forKey: .text))
    case let type:
      throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "No message \(type)")
    }
  }

  /// A message as WebKit hands it over.
  public init(body: Any) throws {
    guard JSONSerialization.isValidJSONObject(body) else {
      throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Not a JSON object"))
    }

    self = try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: body))
  }
}

/// What the app calls on the page's `window.visorPhone`, each with an input the page checks. The editor
/// serves the tabs', a diff `showFile`, `scope` and `sendReview`, and a file's diff `side`.
public enum EditorMethod: String, CaseIterable, Sendable {
  case message, sent, dismiss, refresh, reveal, openTab, closeTab, closeOtherTabs, showFile, scope, run, side
  case sendReview
}

/// The page's commands the app offers in its bar and edit menu, by their ids in
/// `packages/editor/src/tab-commands.ts`.
public enum EditorCommand: String, CaseIterable, Sendable {
  case comment = "comment-lines"
  case explain = "explain-this"
  case fix = "fix-this"
  case definition = "go-to-definition"
  case findFiles = "find-files"
  case search = "search-code"
  case save = "save-file"
}
