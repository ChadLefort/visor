import Foundation

public struct HelpLink: Decodable, Sendable, Identifiable {
  public enum ID: String, Decodable, Sendable {
    case docs, releases, problem, privacy
  }

  public let id: ID
  public let label: String
  public let url: URL

  public static var all: [HelpLink] { Contract.shared.helpLinks }
}
