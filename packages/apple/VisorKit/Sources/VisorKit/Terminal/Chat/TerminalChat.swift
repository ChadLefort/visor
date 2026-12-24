import Foundation

public enum TerminalChatInterrupt: String, OpenEnum, Sendable, Equatable, CaseIterable {
  case escape
  case ctrlC = "ctrl-c"

  public init(unknown: String) { self = .escape }

  public var key: TerminalChatKey {
    switch self {
    case .escape: .escape
    case .ctrlC: .ctrlC
    }
  }
}

public enum TerminalChatKey: String, Codable, Sendable, Equatable, CaseIterable {
  case enter, escape, down, space, tab
  case ctrlC = "ctrl-c"
}

public enum TerminalChatState: String, OpenEnum, Sendable, Equatable, CaseIterable {
  case ready, waiting, unsupported, ambiguous

  public init(unknown: String) { self = .unsupported }
}

public struct TerminalChatSession: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let title: String?
  public let label: String
  public let updatedAt: String
}

public struct TerminalChatModel: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let label: String

  public var title: String { label.isEmpty ? id : label }

  public var detail: String? { title == id ? nil : id }
}

public struct TerminalChatModelGroup: Identifiable, Hashable, Sendable {
  public let title: String
  public let providerMark: String
  public let models: [TerminalChatModel]

  public var id: String { providerMark }
}

public enum TerminalChatAgentState: String, OpenEnum, Hashable, Sendable, CaseIterable {
  case running, done, failed, stopped

  public init(unknown: String) { self = .done }

  public var label: String { rawValue.capitalized }
}

public struct TerminalChatAgent: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let name: String
  public let description: String?
  public let state: TerminalChatAgentState
}

public struct TerminalChatWorkflow: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let name: String
  public let state: TerminalChatAgentState
  public let progress: String
  public let agents: [TerminalChatAgent]
}

public struct TerminalChatApproval: Hashable, Decodable, Sendable {
  public let title: String
  public let detail: String?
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

public struct TerminalChatSent: Equatable, Sendable, Encodable {
  public let text: String
  public let images: Int

  public init(text: String, images: Int) {
    self.text = text
    self.images = images
  }
}

public struct TerminalChatQueued: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let text: String
  public let images: Int
  public let handedBack: Bool?
  public let sending: Bool?

  public var state: String {
    if handedBack == true { return "Not sent yet. Goes with your next message." }

    return sending == true ? "Sending" : "Queued"
  }

  public var content: MessagePick.Split {
    guard text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      return MessagePick.split(text: text, images: [])
    }

    return MessagePick.split(text: images == 1 ? "1 image" : "\(images) images", images: [])
  }
}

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
  public let confirm: Bool?
  public let questions: [TerminalChatQuestionItem]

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
  public let error: String?
  public let sessionId: String?
  public let agentId: String?
  public let agents: [TerminalChatAgent]?
  public let workflows: [TerminalChatWorkflow]?
  public let model: String?
  public let availableModels: [TerminalChatModel]?
  public let context: AgentStatus.Context?
  public let providerUsage: ProviderUsage?
  /// The thinking level the transcript last set, kept as sent so a level the app doesn't know isn't guessed.
  public let thinkingLevel: String?
  public let question: TerminalChatQuestion?
  public let approval: TerminalChatApproval?
  public let messages: [Message]
  public let artifacts: [ClaudeArtifact]?
  public let queued: [TerminalChatQueued]?
  public let canSendNow: Bool?
  public let tools: [LiveTool]
  public let hasEarlier: Bool
  public let candidates: [TerminalChatSession]
  public let state: TerminalChatState
  public let revision: Int

  public var models: [TerminalChatModel] { availableModels ?? [] }

  public var subagents: [TerminalChatAgent] { agents ?? [] }

  public var runs: [TerminalChatWorkflow] { workflows ?? [] }

  public var hasAgents: Bool { !subagents.isEmpty || !runs.isEmpty }

  public var waiting: [TerminalChatQueued] { queued ?? [] }

  // oxlint-disable-next-line visor/comments -- the server's send-now sends the whole queue
  /// The message Send now shows by. It sends everything queued, so only the last one offers it.
  public var sendsNow: TerminalChatQueued.ID? {
    canSendNow == true ? waiting.last { $0.handedBack != true && $0.sending != true }?.id : nil
  }

  public var showsThinking: Bool { status == .working && tools.isEmpty }

  public var latestArtifacts: [String: ClaudeArtifact] {
    Dictionary((artifacts ?? []).map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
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

  public var modelGroups: [TerminalChatModelGroup] {
    guard !models.isEmpty else { return [] }

    guard models.contains(where: { ModelReference(rawValue: $0.id) != nil }) else {
      return [TerminalChatModelGroup(title: agentName, providerMark: providerMarkId, models: models)]
    }

    var order: [String] = []
    var byProvider: [String: [TerminalChatModel]] = [:]

    for choice in models {
      let provider = ModelReference(rawValue: choice.id)?.provider ?? providerMarkId

      if byProvider[provider] == nil { order.append(provider) }

      byProvider[provider, default: []].append(choice)
    }

    return order.map { provider in
      TerminalChatModelGroup(
        title: ProviderName.of(provider), providerMark: provider, models: byProvider[provider] ?? [])
    }
  }

  public func modelGroups(matching query: String) -> [TerminalChatModelGroup] {
    let query = query.trimmingCharacters(in: .whitespaces)

    guard !query.isEmpty else { return modelGroups }

    return modelGroups.compactMap { group in
      let models = group.models.filter {
        $0.id.localizedStandardContains(query) || $0.title.localizedStandardContains(query)
      }

      return models.isEmpty
        ? nil : TerminalChatModelGroup(title: group.title, providerMark: group.providerMark, models: models)
    }
  }

  public var agentName: String { name.isEmpty ? (harness?.capitalized ?? "Agent") : name }

  public func runs(_ choice: TerminalChatModel) -> Bool { model == choice.id || model == choice.label }

  public func withModel(_ nextModel: String?) -> TerminalChatSnapshot {
    TerminalChatSnapshot(
      harness: harness, mark: mark, name: name, interrupt: interrupt, status: status, promptId: promptId,
      error: error, sessionId: sessionId, agentId: agentId, agents: agents, workflows: workflows,
      model: nextModel, availableModels: availableModels, context: context, providerUsage: providerUsage,
      thinkingLevel: thinkingLevel, question: question, approval: approval, messages: messages,
      artifacts: artifacts, queued: queued, canSendNow: canSendNow, tools: tools,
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

  public static func thinkingCommand(harness: String?, argument: String) -> TerminalThinkingCommand? {
    guard let thinking = Contract.shared.terminal.chatCommands(for: harness).thinking else { return nil }

    let typed = argument.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    if typed.isEmpty { return .command(thinking.command) }

    if thinking.levels.contains(typed) { return .command("\(thinking.command) \(typed)") }

    return .error(
      thinking.levels.isEmpty
        ? "Pick the level in \(thinking.command)." : "Use one of: \(thinking.levels.joined(separator: ", ")).")
  }

  public static func menu(harness: String?) -> [TerminalMenuItem] {
    harness.flatMap { Contract.shared.terminal.chatMenus[$0] } ?? []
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
