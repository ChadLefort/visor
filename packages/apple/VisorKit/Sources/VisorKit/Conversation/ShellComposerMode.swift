import Foundation

public enum ShellComposerMode: String, Sendable, Equatable {
  case shared
  case `private`

  public var isShared: Bool { self == .shared }

  public var badgeLabel: String {
    switch self {
    case .shared: "bash"
    case .private: "bash, not shared"
    }
  }

  public var placeholder: String {
    switch self {
    case .shared: "Run a command in this directory"
    case .private: "Run a command (not shared with Visor)"
    }
  }

  public var toggled: ShellComposerMode {
    self == .shared ? .private : .shared
  }

  public static func onTextInput(_ text: String, isEmpty: Bool, current: ShellComposerMode?) -> ShellComposerMode? {
    guard isEmpty, text == "!", current != .private else { return nil }

    return current == .shared ? .private : .shared
  }
}

public struct ShellCommandRetry: Equatable, Sendable {
  public let command: String
  public let shared: Bool
  public let requestId: String

  public init(command: String, shared: Bool, requestId: String) {
    self.command = command
    self.shared = shared
    self.requestId = requestId
  }

  public static func requestId(
    for command: String, shared: Bool, previous: ShellCommandRetry?,
    makeId: () -> String = { UUID().uuidString.lowercased() }
  ) -> ShellCommandRetry {
    if let previous, previous.command == command, previous.shared == shared {
      return previous
    }

    return ShellCommandRetry(command: command, shared: shared, requestId: makeId())
  }
}
