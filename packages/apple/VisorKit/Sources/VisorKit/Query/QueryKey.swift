import CryptoKit
import Foundation

public struct QueryKey: Hashable, Sendable, CustomStringConvertible {
  public let parts: [String]

  public init(_ parts: [String]) { self.parts = parts }

  public init(_ parts: String...) { self.parts = parts }

  public func appending(_ more: String...) -> QueryKey { QueryKey(parts + more) }

  public func starts(with prefix: QueryKey) -> Bool { parts.starts(with: prefix.parts) }

  public var description: String { parts.joined(separator: "/") }

  var logLabel: String { Log.safePath(description) }

  var fileGroup: String { Self.hash(parts.prefix(1)).prefix(16) + "-" }

  var fileName: String { fileGroup + Self.hash(parts[...]) }

  private static func hash(_ parts: ArraySlice<String>) -> String {
    SHA256.hash(data: Data(parts.joined(separator: "\u{1F}").utf8)).hex
  }
}
