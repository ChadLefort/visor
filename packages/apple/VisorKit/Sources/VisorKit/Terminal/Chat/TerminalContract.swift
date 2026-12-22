struct TerminalChatCommands: Decodable, Sendable {
  struct Thinking: Decodable, Sendable {
    let command: String
    let levels: [String]
  }

  let modelPicker: String
  let directModelSwitch: Bool
  let resumePicker: String
  let directResume: Bool
  let thinking: Thinking?
}

public struct PaneComposer: Decodable, Sendable {
  public let folder: String?
  public let skills: [TerminalMenuItem]
}

public struct TerminalMenuItem: Decodable, Sendable, Equatable {
  public let name: String
  public let description: String
  public let typed: String
  public let argument: String?
  public let showsInTerminal: Bool?
  public let searchOnly: Bool?
  public let thinking: Bool?
}

public struct TerminalChatLimits: Decodable, Sendable {
  public let `default`: Int
  public let step: Int
  public let min: Int
  public let streamMin: Int
  public let max: Int
  public let loadAheadScreens: Int

  public static var server: TerminalChatLimits { Contract.shared.terminal.chatLimits }
}

struct TerminalChatEventNames: Decodable, Sendable {
  let snapshot: String
}

struct TerminalContract: Decodable, Sendable {
  struct Limit: Decodable, Sendable {
    let min: Int
    let max: Int
  }

  let limits: [String: Limit]
  let rexActions: [String]
  let rexStatuses: [String]
  let rexShellPrograms: [String]
  let agentMarks: [AgentMark]
  let chatHarnesses: [String]
  let chatHarnessNames: [String]
  let chatCommands: [String: TerminalChatCommands]
  let chatDefaultCommands: TerminalChatCommands
  let chatMenus: [String: [TerminalMenuItem]]
  let chatCompactCommand: String
  let chatLimits: TerminalChatLimits
  let chatEvents: TerminalChatEventNames
  let chatAgentStates: [String]
  let chatInterrupts: [String]
  let chatKeys: [String]
  let chatStates: [String]
  let chatSubmitModes: [String]

  struct AgentMark: Decodable, Sendable {
    let command: String
    let mark: String
  }

  let fromPalette: [String: String]

  func chatCommands(for harness: String?) -> TerminalChatCommands {
    guard let harness, let found = chatCommands[harness] else { return chatDefaultCommands }

    return found
  }

  static func clamp(_ value: Int, _ key: String) -> Int {
    guard let limit = Contract.shared.terminal.limits[key] else { return value }

    return min(max(value, limit.min), limit.max)
  }
}
