import Foundation

public enum TerminalChatInterrupt: String, Decodable, Sendable, Equatable, CaseIterable {
  case escape
  case ctrlC = "ctrl-c"

  public var key: TerminalChatKey {
    switch self {
    case .escape: .escape
    case .ctrlC: .ctrlC
    }
  }
}

/// A key the server types into an agent's terminal; it alone knows the bytes for each.
public enum TerminalChatKey: String, Codable, Sendable, Equatable, CaseIterable {
  case enter, escape, down, space, tab
  case ctrlC = "ctrl-c"
}

public enum TerminalChatState: String, Decodable, Sendable, Equatable, CaseIterable {
  case ready, waiting, unsupported, ambiguous
}

public struct TerminalChatSession: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let title: String?
  /// What pickers call the session, as the server names it.
  public let label: String
  public let updatedAt: String
}

public struct TerminalChatModel: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let label: String
}

/// Whether a subagent still works; a state from a newer server reads as done.
public enum TerminalChatAgentState: String, OpenEnum, Hashable, Sendable, CaseIterable {
  case running, done

  public init(unknown: String) { self = .done }
}

/// A subagent the agent's session started, as its harness records it.
public struct TerminalChatAgent: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  /// Its name or type, like `Explore`.
  public let name: String
  /// What it was asked to do.
  public let description: String?
  public let state: TerminalChatAgentState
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

/// How a question is answered; one from a newer server answers as the common menu does.
public enum TerminalChatQuestionSubmitMode: String, OpenEnum, Hashable, Sendable, CaseIterable {
  case tuiMenu = "tui-menu"
  /// OpenCode's form, which moves on from a multi-select with Tab.
  case tuiForm = "tui-form"
  case prompt

  public init(unknown: String) { self = .tuiMenu }
}

public struct TerminalChatQuestionAnswer: Hashable, Sendable {
  public let selectedIndices: [Int]
  public let customText: String?

  public init(selectedIndices: [Int] = [], customText: String? = nil) {
    self.selectedIndices = selectedIndices
    self.customText = customText
  }
}

/// One write into an agent's terminal, sent to the server, which encodes and spaces the steps.
public enum TerminalChatKeyStep: Equatable, Sendable, Encodable {
  case paste(String)
  case key(TerminalChatKey)

  private enum CodingKeys: String, CodingKey { case kind, text, key }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .paste(let text):
      try container.encode("paste", forKey: .kind)
      try container.encode(text, forKey: .text)
    case .key(let key):
      try container.encode("key", forKey: .kind)
      try container.encode(key, forKey: .key)
    }
  }
}

public struct TerminalChatQuestion: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let submitMode: TerminalChatQuestionSubmitMode
  /// Whether a review follows the last answer; unset, after several questions or a form's multi-select.
  public let confirm: Bool?
  public let questions: [TerminalChatQuestionItem]

  /// Turns answers into the key steps `packages/shared/src/terminal-chat.ts` makes for them.
  public func encodeAnswers(_ answers: [TerminalChatQuestionAnswer]) -> [TerminalChatKeyStep] {
    if submitMode == .prompt {
      let text = questions.enumerated().compactMap { index, item -> String? in
        let answer = index < answers.count ? answers[index] : TerminalChatQuestionAnswer()
        let formatted = Self.formatPromptAnswer(item: item, answer: answer)

        return formatted.isEmpty ? nil : formatted
      }
      .joined(separator: "\n")

      return text.isEmpty ? [] : [.paste(text), .key(.enter)]
    }

    var steps: [TerminalChatKeyStep] = []
    let form = submitMode == .tuiForm

    for (index, item) in questions.enumerated() {
      let answer = index < answers.count ? answers[index] : TerminalChatQuestionAnswer()

      steps.append(contentsOf: Self.encodeSingleMenuAnswer(item: item, answer: answer, form: form))
    }

    if confirm ?? (questions.count > 1 || (form && questions.contains { $0.multiSelect == true })) {
      steps.append(.key(.enter))
    }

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
    item: TerminalChatQuestionItem, answer: TerminalChatQuestionAnswer, form: Bool
  ) -> [TerminalChatKeyStep] {
    var steps: [TerminalChatKeyStep] = []
    let custom = answer.customText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    if item.multiSelect == true {
      let indices = Set(answer.selectedIndices.filter { $0 >= 0 && $0 < item.options.count }).sorted()
      var cursor = 0

      for index in indices {
        for _ in cursor..<index { steps.append(.key(.down)) }

        steps.append(.key(.space))
        cursor = index
      }

      if !custom.isEmpty {
        for _ in cursor..<item.options.count { steps.append(.key(.down)) }

        steps.append(.paste(custom))
        steps.append(.key(.enter))
      } else if !form {
        for _ in cursor..<(item.options.count + 1) { steps.append(.key(.down)) }

        steps.append(.key(.enter))
      }

      // A form's multi-select only toggles on Enter or Space, and moves on with Tab.
      if form { steps.append(.key(.tab)) }

      return steps
    }

    if !custom.isEmpty {
      for _ in 0..<item.options.count { steps.append(.key(.down)) }

      steps.append(.paste(custom))
      steps.append(.key(.enter))

      return steps
    }

    let chosen = answer.selectedIndices.first ?? 0
    let clamped = min(max(chosen, 0), max(item.options.count - 1, 0))

    for _ in 0..<clamped { steps.append(.key(.down)) }

    steps.append(.key(.enter))

    return steps
  }
}

/// What `/thinking` does in an agent's terminal: type a command, or say which levels it takes.
public enum TerminalThinkingCommand: Equatable, Sendable {
  case command(String)
  case error(String)
}

public struct TerminalChatSnapshot: Equatable, Decodable, Sendable {
  public let harness: String?
  public let mark: String
  public let name: String
  public let interrupt: TerminalChatInterrupt
  public let status: RexStatus?
  /// What a blocked pane asks, which an answer to it carries so a newer prompt refuses it.
  public let promptId: String?
  /// Why the transcript couldn't be read, while the last one read stays shown.
  public let error: String?
  public let sessionId: String?
  /// The subagent of the session the transcript is, or nil for the session's own.
  public let agentId: String?
  /// The session's subagents, newest first; an older server sends none.
  public let agents: [TerminalChatAgent]?
  public let model: String?
  public let availableModels: [TerminalChatModel]?
  public let context: AgentStatus.Context?
  public let providerUsage: ProviderUsage?
  public let thinking: String?
  /// The thinking level the transcript last set, kept as sent so a level the app doesn't know isn't guessed.
  public let thinkingLevel: String?
  public let question: TerminalChatQuestion?
  public let messages: [Message]
  public let tools: [LiveTool]
  public let hasEarlier: Bool
  public let candidates: [TerminalChatSession]
  public let state: TerminalChatState
  public let revision: Int

  public var models: [TerminalChatModel] { availableModels ?? [] }

  public var subagents: [TerminalChatAgent] { agents ?? [] }

  public var contextPercent: Double? {
    guard let tokens = context?.tokens, let window = context?.window, window > 0 else { return nil }

    return max(0, min(100, tokens / window * 100))
  }

  public var providerMarkId: String {
    if let provider = providerUsage?.providerId, !provider.isEmpty { return provider }

    if let provider = model.flatMap(ModelReference.init(rawValue:))?.provider { return provider }

    return mark.isEmpty ? (harness ?? "") : mark
  }

  public var shortModelName: String {
    guard let model, !model.isEmpty else { return "Model" }

    if let match = models.first(where: { $0.id == model || $0.label == model }), !match.label.isEmpty {
      return match.label
    }

    return ModelReference(rawValue: model)?.modelId ?? model
  }

  /// Copy with `model` overridden while an in-TUI `/model` command takes effect.
  public func withModel(_ nextModel: String?) -> TerminalChatSnapshot {
    TerminalChatSnapshot(
      harness: harness, mark: mark, name: name, interrupt: interrupt, status: status, promptId: promptId,
      error: error, sessionId: sessionId, agentId: agentId, agents: agents,
      model: nextModel, availableModels: availableModels, context: context, providerUsage: providerUsage,
      thinking: thinking, thinkingLevel: thinkingLevel, question: question, messages: messages, tools: tools,
      hasEarlier: hasEarlier,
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

  /// The levels the agent takes after its thinking command; empty where only its own picker sets one, nil where it has none.
  public static func thinkingLevels(harness: String?) -> [String]? {
    Contract.shared.terminal.chatCommands(for: harness).thinking?.levels
  }

  /// What `/thinking` types into the agent, as `terminalThinkingCommand` in `packages/shared` has it.
  public static func thinkingCommand(harness: String?, argument: String) -> TerminalThinkingCommand? {
    guard let thinking = Contract.shared.terminal.chatCommands(for: harness).thinking else { return nil }

    let typed = argument.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    if typed.isEmpty { return .command(thinking.command) }

    if thinking.levels.contains(typed) { return .command("\(thinking.command) \(typed)") }

    return .error(
      thinking.levels.isEmpty
        ? "Pick the level in \(thinking.command)." : "Use one of: \(thinking.levels.joined(separator: ", ")).")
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
      return match.label
    }

    return "Resume"
  }
}

extension RexConnection {
  /// A pane's chat stream, of a session of its agent or a subagent of it.
  public static func chatPath(
    session: String, block: String, sessionId: String? = nil, agentId: String? = nil, limit: Int? = nil
  ) -> String {
    let base = "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/chat/events"
    var query: [String] = []

    if let sessionId, !sessionId.isEmpty { query.append("sessionId=\(VisorClient.escape(sessionId))") }

    if let agentId, !agentId.isEmpty { query.append("agentId=\(VisorClient.escape(agentId))") }

    if let limit { query.append("limit=\(limit)") }

    return query.isEmpty ? base : "\(base)?\(query.joined(separator: "&"))"
  }

  public static func chatStream(
    _ client: VisorClient, session: String, block: String, sessionId: String? = nil, agentId: String? = nil,
    limit: Int? = nil
  ) -> LiveStream {
    LiveStream(
      client: client,
      path: chatPath(session: session, block: block, sessionId: sessionId, agentId: agentId, limit: limit))
  }

  public static func chatSnapshot(from event: ServerSentEvent) -> TerminalChatSnapshot? {
    guard event.event == Contract.shared.terminal.chatEvents.snapshot else { return nil }

    return try? VisorClient.decoder.decode(TerminalChatSnapshot.self, from: Data(event.data.utf8))
  }
}
