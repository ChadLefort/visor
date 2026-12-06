import Foundation

public struct ToolCall: Sendable, Hashable, Identifiable {
  public let message: Message
  public let live: LiveTool?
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

public enum TimelineItem: Sendable, Hashable, Identifiable {
  case message(Message)
  case batch(id: String, calls: [ToolCall])
  case tool(ToolCall)

  public var id: String {
    switch self {
    case .message(let message): message.id
    case .batch(let id, _): "batch:\(id)"
    case .tool(let call): "tool:\(call.id)"
    }
  }

  // oxlint-disable-next-line visor/comments
  // SwiftUI tracks what a view's body reads, so a row with no artifacts never reads the latest ones and
  // doesn't redraw each time the snapshot that holds them changes.
  public func claudeArtifacts(latest: @autoclosure () -> [String: ClaudeArtifact]) -> [ClaudeArtifact] {
    let raw: [ClaudeArtifact]? =
      switch self {
      case .tool(let call): call.result?.artifacts
      case .message(let message) where message.role == .tool: message.artifacts
      default: nil
      }

    guard let raw, !raw.isEmpty else { return [] }

    let latest = latest()

    return raw.map { latest[$0.id] ?? $0 }
  }
}

public enum Timeline {
  static func standsAlone(_ message: Message, action: String?) -> Bool {
    let info = ToolCatalog.info(message.toolName ?? "")
    let actionAlone = action.map { info?.standaloneActions?.contains($0) == true } ?? false
    let attachment = info?.attachment == true || action.map { info?.attachmentActions?.contains($0) == true } ?? false

    return (info?.standalone == true && !ToolCatalog.hidden(message)) || actionAlone || !(message.images ?? []).isEmpty
      || !(message.artifacts ?? []).isEmpty
      || (attachment && message.toolPhase == "result" && !message.failed)
  }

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
      if ToolCatalog.hidden(message) && !message.failed { continue }

      if message.role == .tool, message.toolPhase == "result", let id = message.toolCallId, called.contains(id) {
        continue
      }

      guard message.role == .tool else {
        items.append(.message(message))

        continue
      }

      let action = ToolCatalog.action(message)
      let alone = standsAlone(message, action: action)

      if message.isToolCall, message.stageReport == nil, alone {
        items.append(
          .tool(
            ToolCall(message: message, live: live[message.toolCallId ?? ""], result: results[message.toolCallId ?? ""]))
        )

        continue
      }

      guard !alone else {
        items.append(.message(message))

        continue
      }

      let call = ToolCall(
        message: message, live: live[message.toolCallId ?? ""], result: results[message.toolCallId ?? ""])

      if let result = call.result,
        standsAlone(result, action: message.toolArguments == nil ? ToolCatalog.action(result) : action)
      {
        items.append(.tool(call))

        continue
      }

      if case .batch(let id, var calls) = items.last {
        items.removeLast()
        calls.append(call)
        items.append(.batch(id: id, calls: calls))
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

    let text = order.map { group in phrases[group].map { $0(totals[group, default: 0]) } ?? group }.joined(
      separator: " · ")

    return text.prefix(1).uppercased() + text.dropFirst()
  }

  public static func workingSummary(_ calls: [ToolCall]) -> String {
    let done = calls.filter { !$0.running }.count

    return done > 0 ? "Working · \(done) done" : "Working"
  }
}
