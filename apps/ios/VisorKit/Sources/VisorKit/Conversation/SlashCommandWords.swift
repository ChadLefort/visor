import Foundation

public struct SlashCommandWords: Decodable, Sendable {
  public let argument: String?
  public let description: String

  public static func of(_ name: String) -> SlashCommandWords? { Contract.shared.slashCommands[name] }
}
