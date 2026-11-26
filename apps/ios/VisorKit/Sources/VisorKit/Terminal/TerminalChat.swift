import Foundation

/// How a terminal chat harness stops a turn in progress.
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

/// Whether the server has matched a transcript for a terminal pane yet.
public enum TerminalChatState: String, Decodable, Sendable, Equatable, CaseIterable {
  case ready, waiting, unsupported, ambiguous
}

/// One candidate transcript session on disk for a terminal pane.
public struct TerminalChatSession: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let title: String?
  public let updatedAt: String
  public let active: Bool

  public var displayTitle: String {
    let trimmed = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    return trimmed.isEmpty ? String(id.prefix(12)) : trimmed
  }
}

/// A model offered by a terminal chat harness's catalog.
public struct TerminalChatModel: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let label: String
}

/// One selectable option in a terminal chat question.
public struct TerminalChatQuestionOption: Hashable, Decodable, Sendable {
  public let label: String
  public let description: String?
}

/// One question inside an interactive terminal chat prompt.
public struct TerminalChatQuestionItem: Hashable, Decodable, Sendable {
  public let question: String
  public let header: String?
  public let multiSelect: Bool?
  public let options: [TerminalChatQuestionOption]
}

/// How answers to a terminal chat question are submitted back to the PTY.
public enum TerminalChatQuestionSubmitMode: String, Hashable, Decodable, Sendable, CaseIterable {
  case tuiMenu = "tui-menu"
  case prompt
}

/// The user's selection and optional freeform response for one question item.
public struct TerminalChatQuestionAnswer: Hashable, Sendable {
  public let selectedIndices: [Int]
  public let customText: String?

  public init(selectedIndices: [Int] = [], customText: String? = nil) {
    self.selectedIndices = selectedIndices
    self.customText = customText
  }
}

/// One ordered PTY input step emitted when submitting terminal chat question answers.
public enum TerminalChatKeyStep: Equatable, Sendable {
  case raw(String)
  case paste(String)
}

/// An interactive question prompt currently waiting on user input inside a terminal pane.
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

/// A live snapshot of an agent CLI's transcript running inside a terminal pane.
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

  /// How full the active session's context window is, from 0 to 100, when known.
  public var contextPercent: Double? {
    guard let tokens = context?.tokens, let window = context?.window, window > 0 else { return nil }

    return max(0, min(100, tokens / window * 100))
  }

  /// Provider id for rendering the model chip icon, matching `ProviderMark`.
  public var providerMarkId: String {
    if let provider = providerUsage?.providerId, !provider.isEmpty { return provider }

    if let model, let slash = model.firstIndex(of: "/"), slash > model.startIndex {
      return String(model[..<slash])
    }

    return mark.isEmpty ? (harness ?? "") : mark
  }

  /// Short model label shown in the composer chip, stripping any leading `provider/` prefix.
  public var shortModelName: String {
    guard let model, !model.isEmpty else { return "Model" }

    if let match = models.first(where: { $0.id == model }), !match.label.isEmpty { return match.label }

    if let slash = model.lastIndex(of: "/") { return String(model[model.index(after: slash)...]) }

    return model
  }

  /// Slash command typed into a running agent CLI to switch its active model.
  public static func modelSwitchCommand(_ modelId: String) -> String {
    "/model \(modelId.trimmingCharacters(in: .whitespacesAndNewlines))"
  }

  /// Slash command typed into a running agent CLI to open its interactive resume picker.
  public static let resumePickerCommand = "/resume"

  /// Slash command to resume a specific session directly in-TUI, when the harness supports it.
  public static func resumeSessionCommand(harness: String?, sessionId: String) -> String? {
    let trimmed = sessionId.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, harness == "claude" else { return nil }

    return "/resume \(trimmed)"
  }

  /// Label for the session switcher chip, preferring the active session title.
  public func sessionChipLabel(selectedSessionId: String?) -> String {
    let activeId = selectedSessionId ?? sessionId

    if let activeId, let match = candidates.first(where: { $0.id == activeId }) {
      return match.displayTitle
    }

    return "Resume"
  }
}

extension RexConnection {
  /// The SSE path for a Rex pane's terminal chat stream, with optional `sessionId` and `limit` query params.
  public static func chatPath(session: String, block: String, sessionId: String? = nil, limit: Int? = nil) -> String {
    let base = "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/chat/events"
    var query: [String] = []

    if let sessionId, !sessionId.isEmpty { query.append("sessionId=\(VisorClient.escape(sessionId))") }

    if let limit { query.append("limit=\(limit)") }

    return query.isEmpty ? base : "\(base)?\(query.joined(separator: "&"))"
  }

  /// Opens a `LiveStream` for a Rex pane's terminal chat transcript.
  public static func chatStream(
    _ client: VisorClient, session: String, block: String, sessionId: String? = nil, limit: Int? = nil
  ) -> LiveStream {
    LiveStream(client: client, path: chatPath(session: session, block: block, sessionId: sessionId, limit: limit))
  }

  /// Decodes a `chat_snapshot` (or `chat_delta`) SSE event into a `TerminalChatSnapshot`.
  public static func chatSnapshot(from event: ServerSentEvent) -> TerminalChatSnapshot? {
    let names = Contract.shared.terminal.chatEvents

    guard event.event == names.snapshot || event.event == names.delta else { return nil }

    return try? VisorClient.decoder.decode(TerminalChatSnapshot.self, from: Data(event.data.utf8))
  }
}
