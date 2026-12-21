import Foundation

public struct ToolPresentation: Sendable, Hashable {
  public let label: String
  public let subject: String
  public let icon: String
  public let command: String?
  public let path: String?
  public let note: String
  public let added: Int
  public let removed: Int
  public let diff: [DiffLine]
  public let inputCode: InputCode?
  public let startLine: Int?
  private let rawOutput: String
  private let running: Bool

  public var output: String { Self.readable(rawOutput) }

  public struct DiffLine: Sendable, Hashable {
    public let kind: PatchFile.Line.Kind
    public let text: String
  }

  public struct InputCode: Sendable, Hashable {
    public let label: String
    public let code: CodeHighlight.Request
  }

  public init(live: LiveTool) {
    self.init(
      name: live.name, arguments: live.arguments, rawOutput: live.output, failed: false, running: true)
  }

  public init(_ call: ToolCall) {
    self.init(
      name: call.name,
      arguments: call.message.toolArguments ?? "",
      rawOutput: call.live?.output ?? call.result?.text ?? "",
      failed: call.failed,
      running: call.running)
  }

  private init(name: String, arguments: String, rawOutput: String, failed: Bool, running: Bool) {
    let info = ToolCatalog.info(name)
    let mcp = ToolCatalog.mcpParts(name)
    let fields = JSONValue.parse(arguments)?.object ?? [:]
    let path = fields["path"]?.string ?? fields["file_path"]?.string
    let command = info?.role == "command" ? fields["command"]?.string : nil
    let subjectField = ["path", "skill", "url", "command", "stage", "question", "query", "prompt"]
      .lazy.compactMap { fields[$0]?.string }.first

    label =
      ToolCatalog.label(name, action: fields["action"]?.string) ?? mcp?.server
      ?? name.replacingOccurrences(of: "_", with: " ")
    subject = Self.short(mcp?.tool ?? command ?? subjectField ?? "")
    icon =
      info?.icon.flatMap(Self.symbol)
      ?? (ToolCatalog.kind(name) == "mcp" ? "puzzlepiece.extension" : "wrench.and.screwdriver")
    self.command = command
    self.path = path
    startLine =
      Self.reads(name, info: info, path: path)
      ? max(1, fields["offset"]?.number.flatMap { Int(exactly: $0.rounded()) } ?? 1) : nil
    inputCode = Self.inputCode(name, info: info, fields: fields, path: path)

    self.rawOutput = rawOutput
    self.running = running
    note = failed ? Self.short(Self.failureLine(Self.readable(rawOutput))) : ""

    var lines: [DiffLine] = []
    var changes: [(before: String, after: String)] = []

    if info?.role == "edit" {
      let edits = fields["edits"]?.array ?? [JSONValue.object(fields)]

      for edit in edits {
        let before = edit["oldText"]?.string ?? edit["old_string"]?.string
        let after = edit["newText"]?.string ?? edit["new_string"]?.string

        guard let before, let after else { continue }

        changes.append((before: before, after: after))
        lines += before.split(separator: "\n", omittingEmptySubsequences: false).map {
          .init(kind: .removed, text: String($0))
        }
        lines += after.split(separator: "\n", omittingEmptySubsequences: false).map {
          .init(kind: .added, text: String($0))
        }
      }
    }

    diff = lines
    let stats = failed ? (added: 0, removed: 0) : Self.editStats(changes)

    added = stats.added
    removed = stats.removed
  }

  /// How the output is colored, if at all: a read file by its path, a finished command's terminal colors, or
  /// JSON.
  public func outputCode(_ output: String) -> CodeHighlight.Request? {
    if startLine != nil, let path { return CodeHighlight.Request(text: output, path: path) }

    if command != nil, !running, rawOutput.unicodeScalars.contains("\u{1B}") {
      return CodeHighlight.Request(text: Self.joined(rawOutput), language: "ansi")
    }

    let trimmed = output.trimmingCharacters(in: .whitespacesAndNewlines)
    let structured =
      (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) || (trimmed.hasPrefix("[") && trimmed.hasSuffix("]"))

    return path == nil && structured ? CodeHighlight.Request(text: output, language: "json") : nil
  }

  private static func reads(_ name: String, info: ToolInfo?, path: String?) -> Bool {
    info?.role == "read" && !(name == "read" && path?.hasSuffix("SKILL.md") == true)
  }

  private static func inputCode(
    _ name: String, info: ToolInfo?, fields: [String: JSONValue], path: String?
  )
    -> InputCode?
  {
    if name == "codemode", let code = fields["code"]?.string {
      return InputCode(label: "Script", code: CodeHighlight.Request(text: code, language: "javascript"))
    }

    guard info?.role == "write", let content = fields["content"]?.string else { return nil }

    return InputCode(label: "Submitted changes", code: CodeHighlight.Request(text: content, path: path))
  }

  // oxlint-disable-next-line visor/comments -- kept in step with the TypeScript port by shared fixtures
  /// Ported from `packages/shared/src/tools/tool-summary.ts`; `tool-summary.fixtures.json` holds both to the same
  /// cases.
  static func failureLine(_ text: String) -> String {
    let lines = String(text.suffix(2000)).components(separatedBy: "\n").map {
      $0.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    let trailer = /command exited with code \d+|\[.*\]|<\/?harness>/.ignoresCase()
    let level = /^\[(?:error|warning|info)\]\s+/.ignoresCase()

    guard let line = lines.last(where: { !$0.isEmpty && $0.wholeMatch(of: trailer) == nil }) else {
      return "Failed"
    }

    return line.replacing(level, with: "")
  }

  static func editStats(_ changes: [(before: String, after: String)]) -> (added: Int, removed: Int) {
    changes.reduce(into: (added: 0, removed: 0)) { total, change in
      let removed = change.before.components(separatedBy: "\n")
      let added = change.after.components(separatedBy: "\n")
      var start = 0
      var end = 0

      while start < removed.count, start < added.count, removed[start] == added[start] { start += 1 }

      while end < removed.count - start, end < added.count - start,
        removed[removed.count - 1 - end] == added[added.count - 1 - end]
      {
        end += 1
      }

      total.added += added.count - start - end
      total.removed += removed.count - start - end
    }
  }

  public static func readable(_ text: String) -> String { TerminalText.plain(joined(text)) }

  private static func joined(_ text: String) -> String {
    guard text.hasPrefix("["), let parts = JSONValue.parse(text)?.array else { return text }

    let texts = parts.compactMap { $0["type"]?.string == "text" ? $0["text"]?.string : nil }

    return texts.isEmpty ? text : texts.joined(separator: "\n")
  }

  static func short(_ text: String) -> String {
    var line = ""
    var gap = false

    for character in text.prefix(2000) {
      if character.isWhitespace {
        gap = !line.isEmpty
      } else {
        if gap { line.append(" ") }

        gap = false
        line.append(character)
      }
    }

    return line.count > 220 ? line.prefix(220) + "…" : line
  }

  static func symbol(_ icon: String) -> String? {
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
    default: nil
    }
  }
}

public struct Question: Codable, Sendable, Hashable {
  public struct Option: Codable, Sendable, Hashable {
    public let label: String
    public let description: String?
  }

  public let id: String
  public let question: String
  public let options: [Option]
  public let command: String?
}

public struct SuggestedReplies: Codable, Sendable, Hashable {
  public let id: String
  public let question: String?
  public let replies: [String]
}

extension Message {
  public static func openQuestion(_ messages: [Message]) -> Question? {
    guard
      let (asked, input) = lastCall(
        in: messages, matching: { ToolCatalog.waits($0) == true }, until: { $0.role == .user && !$0.isReport }),
      let question = input["question"]?.string
    else { return nil }

    if let command = input["command"]?.string, !command.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      let options = [PermissionRequest.allow, PermissionRequest.decline].map {
        Question.Option(label: $0, description: nil)
      }

      return Question(id: asked.id, question: question, options: options, command: command)
    }

    guard let options = input["options"]?.array else { return nil }

    return Question(
      id: asked.id, question: question,
      options: options.compactMap { option in
        option["label"]?.string.map { .init(label: $0, description: option["description"]?.string) }
      },
      command: nil)
  }

  public static func suggestedReplies(_ messages: [Message], dismissed: String? = nil) -> SuggestedReplies? {
    guard
      let (asked, input) = lastCall(
        in: messages, matching: { ToolCatalog.waits($0) != nil }, until: { $0.role == .user }),
      ToolCatalog.waits(asked) == false,
      asked.id != dismissed,
      let offered = input["options"]?.array?.compactMap({ $0["label"] })
    else { return nil }

    // A question that isn't text makes the whole offer unreadable, as the web's schema has it.
    if let question = input["question"], question.string == nil { return nil }

    let replies = offered.compactMap { $0.string?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter {
      !$0.isEmpty
    }
    let question = input["question"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !replies.isEmpty else { return nil }

    return SuggestedReplies(id: asked.id, question: question?.isEmpty == false ? question : nil, replies: replies)
  }

  // oxlint-disable-next-line visor/comments
  /// The stream sends a call's result as its own message without the arguments, so a result is read
  /// with its call.
  private static func lastCall(
    in messages: [Message], matching matches: (Message) -> Bool, until answers: (Message) -> Bool
  ) -> (
    message: Message, input: JSONValue
  )? {
    var hasCandidate = false

    for message in messages.reversed() {
      if answers(message) { break }

      if matches(message), !message.failed {
        hasCandidate = true
        break
      }
    }

    guard hasCandidate else { return nil }

    let pair = { (message: Message) in message.toolCallId.map { [$0, message.toolName ?? ""] } }
    let called = Set(messages.filter { $0.toolPhase == "call" }.compactMap(pair))
    let refused = Set(messages.filter { $0.toolPhase == "result" && $0.failed }.compactMap(pair))
    let last = messages.last { message in
      if answers(message) { return true }

      guard matches(message), !message.failed else { return false }

      guard let key = pair(message) else { return true }

      return message.toolPhase == "result" ? !called.contains(key) : !refused.contains(key)
    }

    guard let last, last.role == .tool, let input = JSONValue.parse(last.toolArguments ?? "") else { return nil }

    return (last, input)
  }
}
