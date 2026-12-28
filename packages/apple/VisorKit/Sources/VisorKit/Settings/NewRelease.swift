import Foundation

public struct NewRelease: Decodable, Sendable, Hashable {
  public enum Offer: String, Sendable {
    case one, all
  }

  private enum CodingKeys: String, CodingKey {
    case title, url, command
    case offer = "update"
  }

  public let title: String
  public let url: URL
  public let offer: Offer?
  let command: String?

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    title = try container.decode(String.self, forKey: .title)
    url = try container.decode(URL.self, forKey: .url)
    command = try container.decodeIfPresent(String.self, forKey: .command)
    offer = try container.decodeIfPresent(String.self, forKey: .offer).flatMap(Offer.init)
  }

  public var update: String? { offer == nil ? command.map { "Update with \($0)" } : nil }
}

public struct ReleaseCheckWords: Decodable, Sendable {
  public let label: String
  public let note: String
  public let link: String

  public static var shared: ReleaseCheckWords { Contract.shared.releaseCheck }
}
