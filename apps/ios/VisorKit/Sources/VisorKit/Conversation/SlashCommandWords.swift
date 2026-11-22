import Foundation

/// What a composer `/` command with fixed words takes and says, as the web offers it.
public struct SlashCommandWords: Decodable, Sendable {
  /// Shown after the name when the command takes text, like `<text>`.
  public let argument: String?
  public let description: String

  /// The words for a command the web offers too, or none for one it doesn't.
  public static func of(_ name: String) -> SlashCommandWords? { Contract.shared.slashCommands[name] }
}
