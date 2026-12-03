import Foundation

public struct NeedDismissal: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let kind: String
  public let title: String
  public let lead: String
  public let reference: String?
  public let status: String

  public var id: String { key }

  public var need: NeedKind { NeedKind(rawValue: kind) ?? .other }
}
