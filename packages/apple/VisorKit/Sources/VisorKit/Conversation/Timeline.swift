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

  public func with(live: LiveTool) -> ToolCall { ToolCall(message: message, live: live, result: result) }
}

public struct TimelineRun: Sendable, Hashable, Identifiable {
  public let id: String
  public let items: [TimelineItem]
  public let ended: Bool

  public var calls: [ToolCall] {
    items.flatMap { item -> [ToolCall] in
      switch item {
      case .batch(_, let calls): calls
      case .tool(let call): [call]
      case .message, .run: []
      }
    }
  }
}

public enum TimelineItem: Sendable, Hashable, Identifiable {
  case message(Message)
  case batch(id: String, calls: [ToolCall])
  case tool(ToolCall)
  case run(TimelineRun)

  public var id: String {
    switch self {
    case .message(let message): message.id
    case .batch(let id, _): "batch:\(id)"
    case .tool(let call): "tool:\(call.id)"
    case .run(let run): "run:\(run.id)"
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
  struct Facts: Sendable {
    let name: String?
    let arguments: String?
    let hidden: Bool
    let action: String?
    let reports: Bool

    init(_ message: Message) {
      name = message.toolName
      arguments = message.toolArguments

      if message.role == .tool {
        let info = ToolCatalog.info(message.toolName ?? "")

        hidden = ToolCatalog.hidden(message)
        action =
          info?.standaloneActions != nil || info?.attachmentActions != nil
          ? ToolCatalog.action(message)
          : nil
      } else {
        hidden = false
        action = nil
      }

      reports = message.stageReport != nil
    }

    func describes(_ message: Message) -> Bool { name == message.toolName && arguments == message.toolArguments }
  }

  static func standsAlone(_ message: Message, action: String?) -> Bool {
    standsAlone(message, action: action, hidden: ToolCatalog.hidden(message))
  }

  private static func standsAlone(
    _ message: Message, action: String?, hidden: Bool, pictures: Bool = true
  ) -> Bool {
    let info = ToolCatalog.info(message.toolName ?? "")
    let actionAlone = action.map { info?.standaloneActions?.contains($0) == true } ?? false
    let attachment = info?.attachment == true || action.map { info?.attachmentActions?.contains($0) == true } ?? false

    return (info?.standalone == true && !hidden) || actionAlone || (pictures && !(message.images ?? []).isEmpty)
      || !(message.artifacts ?? []).isEmpty
      || (attachment && message.toolPhase == "result" && !message.failed)
  }

  public static func items(_ messages: [Message], tools: [LiveTool]) -> [TimelineItem] {
    items(messages, tools: tools, facts: Facts.init)
  }

  static func items(
    _ messages: [Message], tools: [LiveTool], facts: (Message) -> Facts
  ) -> [TimelineItem] {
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

    func call(_ message: Message) -> ToolCall {
      let id = message.toolCallId ?? ""

      return ToolCall(message: message, live: live[id], result: results[id])
    }

    for message in withoutShownImages(messages) + started {
      let known = facts(message)

      if known.hidden && !message.failed { continue }

      if message.role == .tool, message.toolPhase == "result", let id = message.toolCallId, called.contains(id) {
        continue
      }

      guard message.role == .tool else {
        items.append(.message(message))

        continue
      }

      let alone = standsAlone(message, action: known.action, hidden: known.hidden)

      if message.isToolCall, !known.reports, alone {
        items.append(.tool(call(message)))

        continue
      }

      guard !alone else {
        items.append(.message(message))

        continue
      }

      let result = results[message.toolCallId ?? ""]

      if let result,
        standsAlone(
          result, action: message.toolArguments == nil ? facts(result).action : known.action,
          hidden: facts(result).hidden)
      {
        items.append(.tool(call(message)))

        continue
      }

      if case .batch(let id, var calls) = items.last {
        items.removeLast()
        calls.append(call(message))
        items.append(.batch(id: id, calls: calls))
      } else {
        items.append(.batch(id: message.toolCallId ?? message.id, calls: [call(message)]))
      }
    }

    return withFoldedRuns(items)
  }

  private static func withFoldedRuns(_ items: [TimelineItem]) -> [TimelineItem] {
    let starts = items.indices.filter { startsTurn(items[$0]) }

    guard let first = starts.first else { return items }

    let ends = starts.dropFirst() + [items.endIndex]

    return zip(starts, ends).reduce(into: Array(items[..<first])) { shown, bounds in
      let (start, end) = bounds
      let turn = Array(items[start..<end])

      if case .message(let asked) = turn.first, asked.reportOnly == true {
        shown += foldRun(asked.id, turn, ended: end != items.endIndex)
      } else {
        shown += turn
      }
    }
  }

  private static func startsTurn(_ item: TimelineItem) -> Bool {
    guard case .message(let message) = item else { return false }

    return message.role == .user && message.source == nil && message.shell == nil
  }

  private static func foldRun(_ id: String, _ turn: [TimelineItem], ended: Bool) -> [TimelineItem] {
    let report = turn.lastIndex(where: reports)
    var kept: [TimelineItem] = []
    var folded: [TimelineItem] = []

    for (index, item) in turn.enumerated() where index != report {
      if staysWithReport(item) { kept.append(item) } else { folded.append(item) }
    }

    return [.run(TimelineRun(id: id, items: folded, ended: ended))] + (report.map { [turn[$0]] } ?? []) + kept
  }

  private static func reports(_ item: TimelineItem) -> Bool {
    guard case .message(let message) = item, message.role == .assistant else { return false }

    return !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
  }

  private static func staysWithReport(_ item: TimelineItem) -> Bool {
    switch item {
    case .batch, .run: false
    case .message(let message):
      message.role == .tool
        ? stays(message, action: ToolCatalog.action(message))
        : message.shell != nil || (message.role == .system && message.failed)
    case .tool(let call):
      [call.message, call.result].compactMap { $0 }.contains { message in
        stays(message, action: ToolCatalog.action(call.message.toolArguments == nil ? message : call.message))
      }
    }
  }

  private static func stays(_ message: Message, action: String?) -> Bool {
    message.toolName == "generate_image"
      || standsAlone(message, action: action, hidden: ToolCatalog.hidden(message), pictures: false)
  }

  public static var runSteps: String { Contract.shared.runSteps }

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

      let text = shown.reduce(message.text, without)

      guard text != message.text else { return message }

      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

      return trimmed.isEmpty ? nil : message.with(text: trimmed)
    }
  }

  private static func without(_ text: String, image path: String) -> String {
    let embed = "](\(path))"
    var pieces = text.components(separatedBy: embed)
    let rest = pieces.removeLast()

    let kept = pieces.map { piece in
      let label = piece.lastIndex(of: "]").map { piece[piece.index(after: $0)...] } ?? piece[...]

      return label.firstRange(of: "![").map { String(piece[..<$0.lowerBound]) } ?? piece + embed
    }

    return kept.joined() + rest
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

public struct TimelineBuilder: Sendable {
  public private(set) var items: [TimelineItem] = []
  private var messages: [Message] = []
  private var tools: [LiveTool] = []
  private var facts: [String: Timeline.Facts] = [:]

  public init() {}

  /// The items leave out what a running call has printed so far, which changes many times a second and
  /// only an open row shows.
  public mutating func update(_ messages: [Message], tools: [LiveTool]) -> Bool {
    let tools = tools.map { LiveTool(id: $0.id, name: $0.name, arguments: $0.arguments, output: "") }

    if messages == self.messages, tools == self.tools { return false }

    var known = facts
    var used: [String: Timeline.Facts] = [:]
    let built = Timeline.items(messages, tools: tools) { message in
      let facts = known[message.id].flatMap { $0.describes(message) ? $0 : nil } ?? Timeline.Facts(message)

      known[message.id] = facts
      used[message.id] = facts

      return facts
    }

    self.messages = messages
    self.tools = tools
    facts = used

    guard built != items else { return false }

    items = built

    return true
  }
}
