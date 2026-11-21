import Foundation

/// How one tool call reads: its label, what it was about and what came back.
public struct ToolPresentation: Sendable, Hashable {
  public let label: String
  public let subject: String
  public let icon: String
  public let command: String?
  public let path: String?
  public let output: String
  public let note: String
  public let added: Int
  public let removed: Int
  public let diff: [DiffLine]

  public struct DiffLine: Sendable, Hashable {
    public enum Kind: Sendable { case added, removed, context }

    public let kind: Kind
    public let text: String
  }

  public init(_ call: ToolCall) {
    let name = call.name
    let info = ToolCatalog.info(name)
    let mcp = ToolCatalog.mcpParts(name)
    let fields = JSONValue.parse(call.message.toolArguments ?? "")?.object ?? [:]
    let path = fields["path"]?.string ?? fields["file_path"]?.string
    let command = info?.role == "command" ? fields["command"]?.string : nil
    let subjectField = ["path", "skill", "url", "command", "stage", "question", "query", "prompt"]
      .lazy.compactMap { fields[$0]?.string }.first

    label = info?.label ?? mcp?.server ?? name.replacingOccurrences(of: "_", with: " ")
    subject = Self.short(mcp?.tool ?? command ?? subjectField ?? "")
    icon = Self.symbol(info?.icon, kind: ToolCatalog.kind(name))
    self.command = command
    self.path = path

    let raw = call.live?.output ?? call.result?.text ?? ""

    output = Self.readable(raw)
    note = call.failed ? Self.short(output.split(separator: "\n").first.map(String.init) ?? "Failed") : ""

    var lines: [DiffLine] = []

    if info?.role == "edit" {
      let edits = fields["edits"]?.array ?? [JSONValue.object(fields)]

      for edit in edits {
        let before = edit["oldText"]?.string ?? edit["old_string"]?.string
        let after = edit["newText"]?.string ?? edit["new_string"]?.string

        guard let before, let after else { continue }

        lines += before.split(separator: "\n", omittingEmptySubsequences: false).map {
          .init(kind: .removed, text: String($0))
        }
        lines += after.split(separator: "\n", omittingEmptySubsequences: false).map {
          .init(kind: .added, text: String($0))
        }
      }
    }

    diff = lines
    added = lines.filter { $0.kind == .added }.count
    removed = lines.filter { $0.kind == .removed }.count
  }

  /// The text a result carries, from the content parts tools answer with.
  public static func readable(_ text: String) -> String {
    guard text.hasPrefix("["), let parts = JSONValue.parse(text)?.array else { return strip(text) }

    let texts = parts.compactMap { $0["type"]?.string == "text" ? $0["text"]?.string : nil }

    return texts.isEmpty ? strip(text) : strip(texts.joined(separator: "\n"))
  }

  // Terminal colours don't belong in a text view.
  private static func strip(_ text: String) -> String {
    text.replacing(/\u{1B}\[[0-9;]*m/, with: "")
  }

  static func short(_ text: String) -> String {
    let line = String(text.prefix(2000)).replacing(/\s+/, with: " ").trimmingCharacters(in: .whitespaces)

    return line.count > 220 ? line.prefix(220) + "…" : line
  }

  static func symbol(_ icon: String?, kind: String) -> String {
    switch icon {
    case "file": "doc.text"
    case "edit": "pencil"
    case "terminal": "terminal"
    case "flag": "flag"
    case "folder": "folder"
    case "agent": "person.2"
    case "checklist": "checklist"
    case "question": "questionmark.bubble"
    case "search": "magnifyingglass"
    case "globe": "globe"
    case "image": "photo"
    default: kind == "mcp" ? "puzzlepiece.extension" : "wrench.and.screwdriver"
    }
  }
}

extension Message {
  /// Replies the agent offered, from its last `suggest_replies` call, until the owner answers.
  public static func suggestedReplies(_ messages: [Message]) -> [String] {
    guard
      let last = messages.last(where: { ($0.role == .user && $0.source != "agent") || $0.toolName == "suggest_replies" }
      ),
      last.toolName == "suggest_replies", last.toolPhase == "call",
      let replies = JSONValue.parse(last.toolArguments ?? "")?["replies"]?.array
    else { return [] }

    return replies.compactMap { $0.string?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
  }

  /// The agent's open `ask_question`, with its options, while the owner hasn't answered.
  public static func openQuestion(_ messages: [Message]) -> (question: String, options: [String])? {
    guard
      let last = messages.last(where: {
        ($0.role == .user && $0.source != "agent") || ($0.toolName == "ask_question" && !$0.failed)
      }),
      last.role == .tool,
      let input = JSONValue.parse(last.toolArguments ?? ""),
      let question = input["question"]?.string
    else { return nil }

    return (question, input["options"]?.array?.compactMap { $0["label"]?.string } ?? [])
  }
}
