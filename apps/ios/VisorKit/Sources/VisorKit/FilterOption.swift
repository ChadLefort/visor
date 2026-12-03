import Foundation

public struct FilterOption: Sendable, Hashable, Identifiable {
  public let name: String
  public let count: Int

  public var id: String { name }
}
