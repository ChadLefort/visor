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

  private enum CodingKeys: String, CodingKey {
    case key, kind, title, lead, reference, status
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    key = try container.decode(String.self, forKey: .key)
    kind = try container.decode(String.self, forKey: .kind)
    title = try container.decode(String.self, forKey: .title)
    lead = try container.decodeIfPresent(String.self, forKey: .lead) ?? ""
    reference = try container.decodeIfPresent(String.self, forKey: .reference)
    status = try container.decodeIfPresent(String.self, forKey: .status) ?? "Dismissed"
  }
}
