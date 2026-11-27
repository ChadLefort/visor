import Foundation

public enum TerminalChatInterrupt: String, Decodable, Sendable, Equatable, CaseIterable {
  case escape
  case ctrlC = "ctrl-c"

  public var bytes: [UInt8] {
    switch self {
    case .escape: [0x1B]
    case .ctrlC: [0x03]
    }
  }
}

public enum TerminalChatControl: Sendable, Equatable, CaseIterable {
  case approve
  case cancel

  public var bytes: [UInt8] {
    switch self {
    case .approve: [0x0D]
    case .cancel: TerminalChatInterrupt.escape.bytes
    }
  }
}

public enum TerminalChatState: String, Decodable, Sendable, Equatable, CaseIterable {
  case ready, waiting, unsupported, ambiguous
}

public struct TerminalChatSession: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let title: String?
  public let updatedAt: String

  public var displayTitle: String {
    let trimmed = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    return trimmed.isEmpty ? String(id.prefix(12)) : trimmed
  }
}

public struct TerminalChatModel: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let label: String
}

public struct TerminalChatQuestionOption: Hashable, Decodable, Sendable {
  public let label: String
  public let description: String?
}

public struct TerminalChatQuestionItem: Hashable, Decodable, Sendable {
  public let question: String
  public let header: String?
  public let multiSelect: Bool?
  public let options: [TerminalChatQuestionOption]
}

public enum TerminalChatQuestionSubmitMode: String, Hashable, Decodable, Sendable, CaseIterable {
  case tuiMenu = "tui-menu"
  case prompt
}

public struct TerminalChatQuestionAnswer: Hashable, Sendable {
  public let selectedIndices: [Int]
  public let customText: String?

  public init(selectedIndices: [Int] = [], customText: String? = nil) {
    self.selectedIndices = selectedIndices
    self.customText = customText
  }
}

public enum TerminalChatKeyStep: Equatable, Sendable {
  case raw(String)
  case paste(String)
}

public struct TerminalChatQuestion: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let submitMode: TerminalChatQuestionSubmitMode
  public let questions: [TerminalChatQuestionItem]

  private static let downArrow = "\u{1B}[B"

  /// Encodes user answers into ordered PTY keystrokes and bracketed pastes matching `packages/shared/src/terminal-chat.ts`.
  public func encodeAnswers(_ answers: [TerminalChatQuestionAnswer]) -> [TerminalChatKeyStep] {
    if submitMode == .prompt {
      let text = questions.enumerated().compactMap { index, item -> String? in
        let answer = index < answers.count ? answers[index] : TerminalChatQuestionAnswer()
        let formatted = Self.formatPromptAnswer(item: item, answer: answer)

        return formatted.isEmpty ? nil : formatted
      }
      .joined(separator: "\n")

      return text.isEmpty ? [] : [.paste(text), .raw("\r")]
    }

    var steps: [TerminalChatKeyStep] = []

    for (index, item) in questions.enumerated() {
      let answer = index < answers.count ? answers[index] : TerminalChatQuestionAnswer()

      steps.append(contentsOf: Self.encodeSingleMenuAnswer(item: item, answer: answer))
    }

    if questions.count > 1 { steps.append(.raw("\r")) }

    return steps
  }

  private static func formatPromptAnswer(item: TerminalChatQuestionItem, answer: TerminalChatQuestionAnswer) -> String {
    var parts: [String] = answer.selectedIndices.compactMap { index in
      guard index >= 0, index < item.options.count else { return nil }

      let label = item.options[index].label

      return label.isEmpty ? nil : label
    }

    let custom = answer.customText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    if !custom.isEmpty { parts.append(custom) }

    return parts.joined(separator: ", ")
  }

  private static func encodeSingleMenuAnswer(
    item: TerminalChatQuestionItem, answer: TerminalChatQuestionAnswer
  ) -> [TerminalChatKeyStep] {
    var steps: [TerminalChatKeyStep] = []
    let custom = answer.customText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    if item.multiSelect == true {
      let indices = Set(answer.selectedIndices.filter { $0 >= 0 && $0 < item.options.count }).sorted()
      var cursor = 0

      for index in indices {
        for _ in cursor..<index { steps.append(.raw(downArrow)) }

        steps.append(.raw(" "))
        cursor = index
      }

      if !custom.isEmpty {
        for _ in cursor..<item.options.count { steps.append(.raw(downArrow)) }

        steps.append(.paste(custom))
        steps.append(.raw("\r"))
      } else {
        for _ in cursor..<(item.options.count + 1) { steps.append(.raw(downArrow)) }

        steps.append(.raw("\r"))
      }

      return steps
    }

    if !custom.isEmpty {
      for _ in 0..<item.options.count { steps.append(.raw(downArrow)) }

      steps.append(.paste(custom))
      steps.append(.raw("\r"))

      return steps
    }

    let chosen = answer.selectedIndices.first ?? 0
    let clamped = min(max(chosen, 0), max(item.options.count - 1, 0))

    for _ in 0..<clamped { steps.append(.raw(downArrow)) }

    steps.append(.raw("\r"))

    return steps
  }
}

public struct TerminalChatSnapshot: Equatable, Decodable, Sendable {
  public let harness: String?
  public let mark: String
  public let name: String
  public let interrupt: TerminalChatInterrupt
  public let status: RexStatus
  public let sessionId: String?
  public let model: String?
  public let availableModels: [TerminalChatModel]?
  public let context: AgentStatus.Context?
  public let providerUsage: ProviderUsage?
  public let thinking: String?
  public let question: TerminalChatQuestion?
  public let messages: [Message]
  public let tools: [LiveTool]
  public let hasEarlier: Bool
  public let candidates: [TerminalChatSession]
  public let state: TerminalChatState
  public let revision: Int

  public var models: [TerminalChatModel] { availableModels ?? [] }

  public var contextPercent: Double? {
    guard let tokens = context?.tokens, let window = context?.window, window > 0 else { return nil }

    return max(0, min(100, tokens / window * 100))
  }

  public var providerMarkId: String {
    if let provider = providerUsage?.providerId, !provider.isEmpty { return provider }

    if let model, let slash = model.firstIndex(of: "/"), slash > model.startIndex {
      return String(model[..<slash])
    }

    return mark.isEmpty ? (harness ?? "") : mark
  }

  public var shortModelName: String {
    guard let model, !model.isEmpty else { return "Model" }

    if let match = models.first(where: { $0.id == model || $0.label == model }), !match.label.isEmpty {
      return match.label
    }

    if let slash = model.lastIndex(of: "/") { return String(model[model.index(after: slash)...]) }

    return model
  }

  /// Copy with `model` overridden while an in-TUI `/model` command takes effect.
  public func withModel(_ nextModel: String?) -> TerminalChatSnapshot {
    TerminalChatSnapshot(
      harness: harness, mark: mark, name: name, interrupt: interrupt, status: status, sessionId: sessionId,
      model: nextModel, availableModels: availableModels, context: context, providerUsage: providerUsage,
      thinking: thinking, question: question, messages: messages, tools: tools, hasEarlier: hasEarlier,
      candidates: candidates, state: state, revision: revision)
  }

  public static var compactCommand: String {
    Contract.shared.terminal.chatCompactCommand
  }

  public static var supportedHarnessNames: [String] {
    Contract.shared.terminal.chatHarnessNames
  }

  public static func modelPickerCommand(harness: String? = nil) -> String {
    Contract.shared.terminal.chatCommands(for: harness).modelPicker
  }

  public static func supportsDirectModelSwitch(harness: String? = nil) -> Bool {
    Contract.shared.terminal.chatCommands(for: harness).directModelSwitch
  }

  public static func modelSwitchCommand(_ modelId: String, harness: String? = nil) -> String? {
    let trimmed = modelId.trimmingCharacters(in: .whitespacesAndNewlines)
    let commands = Contract.shared.terminal.chatCommands(for: harness)

    guard !trimmed.isEmpty, commands.directModelSwitch else { return nil }

    return "\(commands.modelPicker) \(trimmed)"
  }

  public static func resumePickerCommand(harness: String? = nil) -> String {
    Contract.shared.terminal.chatCommands(for: harness).resumePicker
  }

  public static func resumeSessionCommand(harness: String?, sessionId: String) -> String? {
    let trimmed = sessionId.trimmingCharacters(in: .whitespacesAndNewlines)
    let commands = Contract.shared.terminal.chatCommands(for: harness)

    guard !trimmed.isEmpty, commands.directResume else { return nil }

    return "\(commands.resumePicker) \(trimmed)"
  }

  public func sessionChipLabel(selectedSessionId: String?) -> String {
    let activeId = selectedSessionId ?? sessionId

    if let activeId, let match = candidates.first(where: { $0.id == activeId }) {
      return match.displayTitle
    }

    return "Resume"
  }
}

extension RexConnection {
  public static func paneKey(session: String, block: String) -> String {
    "rex:\(session):\(block)"
  }

  public static func chatPath(session: String, block: String, sessionId: String? = nil, limit: Int? = nil) -> String {
    let base = "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/chat/events"
    var query: [String] = []

    if let sessionId, !sessionId.isEmpty { query.append("sessionId=\(VisorClient.escape(sessionId))") }

    if let limit { query.append("limit=\(limit)") }

    return query.isEmpty ? base : "\(base)?\(query.joined(separator: "&"))"
  }

  public static func chatStream(
    _ client: VisorClient, session: String, block: String, sessionId: String? = nil, limit: Int? = nil
  ) -> LiveStream {
    LiveStream(client: client, path: chatPath(session: session, block: block, sessionId: sessionId, limit: limit))
  }

  public static func chatSnapshot(from event: ServerSentEvent) -> TerminalChatSnapshot? {
    guard event.event == Contract.shared.terminal.chatEvents.snapshot else { return nil }

    return try? VisorClient.decoder.decode(TerminalChatSnapshot.self, from: Data(event.data.utf8))
  }
}
