import Foundation

/// When a thinking trace folds to its first lines, as `THINKING_FOLD` in `packages/shared` decides.
public enum ThinkingFold {
  struct Rules: Decodable, Sendable {
    let lines: Int
    let characters: Int
  }

  public static var lines: Int { Contract.shared.thinkingFold.lines }

  // UTF-16 units, as the web counts a trace's length.
  public static func folds(_ text: String) -> Bool {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let rules = Contract.shared.thinkingFold

    return trimmed.utf16.count > rules.characters
      || trimmed.split(separator: "\n", omittingEmptySubsequences: false).count > rules.lines
  }
}

/// What `/thinking` asks for in a Visor chat, as `readThinkingCommand` in `packages/shared` reads it.
public enum ThinkingCommand: Equatable, Sendable {
  /// Flips whether chats show thinking.
  case toggle
  case show(Bool)
  case level(ThinkingLevel)
  case unknown(String)

  public init(_ argument: String, levels: [ThinkingLevel]) {
    let typed = argument.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    if typed.isEmpty {
      self = .toggle
    } else if typed == "on" || typed == "off" {
      self = .show(typed == "on")
    } else if let level = levels.first(where: { $0.rawValue == typed }) {
      self = .level(level)
    } else {
      let valid = ["on", "off"] + levels.filter { $0 != .off }.map(\.rawValue)

      self = .unknown("Use /thinking \(valid.joined(separator: ", ")).")
    }
  }
}
