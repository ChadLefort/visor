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
    public let kind: PatchFile.Line.Kind
    public let text: String
  }

  public init(live: LiveTool) {
    self.init(
      name: live.name, arguments: live.arguments, rawOutput: live.output, failed: false)
  }

  public init(_ call: ToolCall) {
    self.init(
      name: call.name,
      arguments: call.message.toolArguments ?? "",
      rawOutput: call.live?.output ?? call.result?.text ?? "",
      failed: call.failed)
  }

  private init(name: String, arguments: String, rawOutput: String, failed: Bool) {
    let info = ToolCatalog.info(name)
    let mcp = ToolCatalog.mcpParts(name)
    let fields = JSONValue.parse(arguments)?.object ?? [:]
    let path = fields["path"]?.string ?? fields["file_path"]?.string
    let command = info?.role == "command" ? fields["command"]?.string : nil
    let subjectField = ["path", "skill", "url", "command", "stage", "question", "query", "prompt"]
      .lazy.compactMap { fields[$0]?.string }.first

    label = info?.label ?? mcp?.server ?? name.replacingOccurrences(of: "_", with: " ")
    subject = Self.short(mcp?.tool ?? command ?? subjectField ?? "")
    icon = Self.symbol(info?.icon, kind: ToolCatalog.kind(name))
    self.command = command
    self.path = path

    output = Self.readable(rawOutput)
    note = failed ? Self.short(output.split(separator: "\n").first.map(String.init) ?? "Failed") : ""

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

  public static func shortTokenCount(_ value: Double) -> String {
    value >= 1000 ? "\((value / 1000).formatted(.number.precision(.fractionLength(0...1))))k" : "\(Int(value))"
  }

  /// The text a result carries, from the content parts tools answer with.
  public static func readable(_ text: String) -> String {
    guard text.hasPrefix("["), let parts = JSONValue.parse(text)?.array else { return strip(text) }

    let texts = parts.compactMap { $0["type"]?.string == "text" ? $0["text"]?.string : nil }

    return texts.isEmpty ? strip(text) : strip(texts.joined(separator: "\n"))
  }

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

/// What the agent asked with `ask_question`, while the owner hasn't answered.
public struct Question: Codable, Sendable, Hashable {
  public struct Option: Codable, Sendable, Hashable {
    public let label: String
    public let description: String?
  }

  /// The call's message, which a new question replaces.
  public let id: String
  public let question: String
  public let options: [Option]
}

/// The replies the agent offered with `suggest_replies`, and the question they answer when it gave one.
public struct SuggestedReplies: Codable, Sendable, Hashable {
  /// The call's message, which a new offer replaces.
  public let id: String
  public let question: String?
  public let replies: [String]
}

extension Message {
  /// The agent's last `ask_question`, while the owner hasn't answered it. A background subagent's
  /// report doesn't answer it.
  public static func openQuestion(_ messages: [Message]) -> Question? {
    guard
      let (id, input) = lastCall("ask_question", in: messages, until: { $0.role == .user && !$0.isReport }),
      let question = input["question"]?.string,
      let options = input["options"]?.array
    else { return nil }

    return Question(
      id: id, question: question,
      options: options.compactMap { option in
        option["label"]?.string.map { .init(label: $0, description: option["description"]?.string) }
      })
  }

  /// The replies the agent offered at the end of its turn, until anyone sends another message, as
  /// `readSuggestedReplies` reads them.
  public static func suggestedReplies(_ messages: [Message]) -> SuggestedReplies? {
    guard
      let (id, input) = lastCall("suggest_replies", in: messages, until: { $0.role == .user }),
      let offered = input["replies"]?.array
    else { return nil }

    // A question that isn't text makes the whole offer unreadable, as the web's schema has it.
    if let question = input["question"], question.string == nil { return nil }

    let replies = offered.compactMap { $0.string?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter {
      !$0.isEmpty
    }
    let question = input["question"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !replies.isEmpty else { return nil }

    return SuggestedReplies(id: id, question: question?.isEmpty == false ? question : nil, replies: replies)
  }

  /// The agent's last call to `tool` that didn't fail, with what it was called with, unless a message
  /// `answers` came after it. The stream sends a call's result as its own message without the
  /// arguments, so a result is read with its call, as `conversationMessages` folds them on the web.
  private static func lastCall(
    _ tool: String, in messages: [Message], until answers: (Message) -> Bool
  ) -> (
    id: String, input: JSONValue
  )? {
    let pair = { (message: Message) in message.toolCallId.map { [$0, message.toolName ?? ""] } }
    let called = Set(messages.filter { $0.toolPhase == "call" }.compactMap(pair))
    let refused = Set(messages.filter { $0.toolPhase == "result" && $0.failed }.compactMap(pair))
    let last = messages.last { message in
      if answers(message) { return true }

      guard message.toolName == tool, !message.failed else { return false }

      guard let key = pair(message) else { return true }

      // A result stands for its call, unless its call is gone from what's loaded.
      return message.toolPhase == "result" ? !called.contains(key) : !refused.contains(key)
    }

    guard let last, last.role == .tool, let input = JSONValue.parse(last.toolArguments ?? "") else { return nil }

    return (last.id, input)
  }
}
