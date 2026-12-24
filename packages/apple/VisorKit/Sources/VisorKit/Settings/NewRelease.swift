import Foundation

public struct NewRelease: Decodable, Sendable, Hashable {
  public let title: String
  public let url: URL
  let command: String?

  public var update: String? { command.map { "Update with \($0)" } }
}

public struct ReleaseCheckWords: Decodable, Sendable {
  public let label: String
  public let note: String
  public let link: String

  public static var shared: ReleaseCheckWords { Contract.shared.releaseCheck }
}
