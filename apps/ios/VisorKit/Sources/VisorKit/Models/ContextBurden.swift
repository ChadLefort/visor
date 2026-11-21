import Foundation

/// What's taking up a conversation's context, `ContextBurdenSchema`: the instructions and each of their
/// sections, the tools offered, and the conversation, largest first.
public struct ContextBurden: Decodable, Sendable, Hashable {
  public struct Item: Decodable, Sendable, Hashable {
    public let label: String
    public let tokens: Double
  }

  public struct Part: Decodable, Sendable, Hashable, Identifiable {
    public let label: String
    public let tokens: Double
    public let items: [Item]

    public var id: String { label }
  }

  public let tokens: Double
  public let parts: [Part]
}
