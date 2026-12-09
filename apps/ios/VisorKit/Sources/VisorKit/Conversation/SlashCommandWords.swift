import Foundation

public struct SlashCommandWords: Decodable, Sendable {
  public let argument: String?
  public let description: String
  public let prompt: String?

  public static func of(_ name: String) -> SlashCommandWords? { Contract.shared.slashCommands[name] }

  public static func skill(_ name: String) -> String { Contract.shared.skillCommand + name }

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /// As `fillSlashTemplate` fills a template's placeholders.
  public static func fill(_ template: String, _ values: [String: String]) -> String {
    values.reduce(template) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
  }

  public func described(_ values: [String: String]) -> String { Self.fill(description, values) }
}
