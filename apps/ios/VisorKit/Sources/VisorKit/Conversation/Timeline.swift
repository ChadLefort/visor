import Foundation

/// A tool call as the transcript shows it, with its output so far while it runs.
public struct ToolCall: Sendable, Hashable, Identifiable {
  public let message: Message
  public let live: LiveTool?
  /// Its result, once it came back.
  public let result: Message?

  public init(message: Message, live: LiveTool?, result: Message?) {
    self.message = message
    self.live = live
    self.result = result
  }

  public var id: String { message.toolCallId ?? message.id }
  public var name: String { message.toolName ?? "" }
  public var running: Bool { live != nil || (result == nil && message.toolPhase == "call") }
  public var failed: Bool { result?.failed == true || message.failed }
}

/// One entry of the transcript: a message, or an unbroken run of tool calls folded together.
public enum TimelineItem: Sendable, Hashable, Identifiable {
  case message(Message)
  case batch(id: String, calls: [ToolCall])
  /// A call that stands apart for what came back: pictures, or something finished to open, like a
  /// voice note.
  case tool(ToolCall)

  public var id: String {
    switch self {
    case .message(let message): message.id
    case .batch(let id, _): "batch:\(id)"
    case .tool(let call): "tool:\(call.id)"
    }
  }
}

public enum Timeline {
  /// What's meant to be seen stays in the conversation rather than folding away with the rest.
  public static func standsAlone(_ message: Message) -> Bool {
    let info = ToolCatalog.info(message.toolName ?? "")

    return info?.standalone == true || !(message.images ?? []).isEmpty
      || (info?.attachment == true && message.toolPhase == "result" && !message.failed)
  }

  /// The transcript's messages, each run of tool calls gathered into a batch with its results,
  /// and live tools that haven't reached it yet, as `timelineItems` in the web app.
  public static func items(_ messages: [Message], tools: [LiveTool]) -> [TimelineItem] {
    let live = Dictionary(tools.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    let results = Dictionary(
      messages.filter { $0.toolPhase == "result" }.compactMap { m in m.toolCallId.map { ($0, m) } },
      uniquingKeysWith: { _, b in b })
    let shown = Set(messages.compactMap(\.toolCallId))
    let called = Set(messages.filter { $0.toolPhase == "call" }.compactMap(\.toolCallId))
    let started = tools.filter { !shown.contains($0.id) }.map {
      Message(
        id: $0.id, role: .tool, text: "", toolName: $0.name, toolCallId: $0.id, toolPhase: "call",
        toolArguments: $0.arguments)
    }
    var items: [TimelineItem] = []

    for message in withoutShownImages(messages) + started {
      let info = ToolCatalog.info(message.toolName ?? "")

      // Its replies show as buttons above the composer instead; a refused call shows like any failure.
      if info?.hidden == true && !message.failed { continue }

      // A result shows with its call, unless its call is gone from what's loaded.
      if message.role == .tool, message.toolPhase == "result", let id = message.toolCallId, called.contains(id) {
        continue
      }

      // A call meant to be seen, like a question, shows on its own with what came back, as the web
      // folds its result into it. A stage's report has its own card.
      if message.role == .tool, message.isToolCall, message.stageReport == nil, standsAlone(message) {
        items.append(
          .tool(
            ToolCall(message: message, live: live[message.toolCallId ?? ""], result: results[message.toolCallId ?? ""]))
        )

        continue
      }

      guard message.role == .tool, !standsAlone(message) else {
        items.append(.message(message))

        continue
      }

      let call = ToolCall(
        message: message, live: live[message.toolCallId ?? ""], result: results[message.toolCallId ?? ""])

      if let result = call.result, standsAlone(result) {
        items.append(.tool(call))

        continue
      }

      if case .batch(let id, let calls) = items.last {
        items[items.count - 1] = .batch(id: id, calls: calls + [call])
      } else {
        items.append(.batch(id: message.toolCallId ?? message.id, calls: [call]))
      }
    }

    return items
  }

  // A generated image already shows with its call, so a reply that embeds the same file would show
  // it twice, as `withoutShownImages` in the web app's presentation has it. One the chat couldn't
  // carry has no copy on its call, so the reply's stays.
  static func withoutShownImages(_ messages: [Message]) -> [Message] {
    let saved = Contract.regex(Contract.shared.savedImage)
    let shown = Set(
      messages.compactMap { message -> String? in
        guard message.toolName == "generate_image", !(message.images ?? []).isEmpty, let saved else { return nil }

        return message.text.firstMatch(of: saved)?.output[1].substring.map(String.init)
      })

    guard !shown.isEmpty else { return messages }

    return messages.compactMap { message in
      guard message.role == .assistant else { return message }

      let text = message.text.replacing(/!\[[^\]]*\]\(([^)\s]+)\)/) { shown.contains(String($0.1)) ? "" : String($0.0) }

      guard text != message.text else { return message }

      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

      return trimmed.isEmpty ? nil : message.with(text: trimmed)
    }
  }

  private static let phrases: [String: @Sendable (Int) -> String] = [
    "read": { $0 == 1 ? "read a file" : "read \($0) files" },
    "edit": { $0 == 1 ? "edited a file" : "edited \($0) files" },
    "write": { $0 == 1 ? "wrote a file" : "wrote \($0) files" },
    "command": { $0 == 1 ? "ran a command" : "ran \($0) commands" },
    "search": { $0 == 1 ? "searched the web" : "searched the web \($0) times" },
    "page": { $0 == 1 ? "read a web page" : "read \($0) web pages" },
    "browser": { _ in "used the browser" },
    "image": { $0 == 1 ? "generated an image" : "generated \($0) images" },
    "agent": { $0 == 1 ? "started an agent" : "started \($0) agents" },
    "tool": { $0 == 1 ? "used a tool" : "used \($0) tools" },
  ]

  /// A finished batch in a line, like "Searched the web · read 2 files".
  public static func summary(_ calls: [ToolCall]) -> String {
    var order: [String] = []
    var totals: [String: Int] = [:]

    for call in calls {
      let group =
        ToolCatalog.mcpParts(call.name).map { "used \($0.server)" }
        ?? ToolCatalog.info(call.name)?.batch ?? "tool"

      if totals[group] == nil { order.append(group) }

      totals[group, default: 0] += 1
    }

    let text = order.map { phrases[$0]?(totals[$0]!) ?? $0 }.joined(separator: " · ")

    return text.prefix(1).uppercased() + text.dropFirst()
  }

  /// What a batch shows while Visor is in it, like "Working · 3 done".
  public static func workingSummary(_ calls: [ToolCall]) -> String {
    let done = calls.filter { !$0.running }.count

    return done > 0 ? "Working · \(done) done" : "Working"
  }
}
