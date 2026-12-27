import Foundation

public struct HelpPage: Decodable, Sendable, Identifiable {
  public enum ID: String, Decodable, Sendable {
    case docs, releases, problem, privacy
  }

  public let id: ID
  public let label: String
  public let url: URL

  public static var all: [HelpPage] { Contract.shared.helpLinks }
}
