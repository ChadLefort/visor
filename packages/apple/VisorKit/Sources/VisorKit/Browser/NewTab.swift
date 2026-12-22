import Foundation

public enum NewTab {
  public enum SectionID: String, Codable, Sendable, CaseIterable {
    case favorites, proxied, localhost, recent

    static let servers: Set<SectionID> = [.proxied, .localhost]

    public var words: Words {
      Contract.shared.newTab.sections.first { $0.id == self }
        ?? Words(id: self, name: rawValue, about: "", whenOff: nil)
    }
  }

  public struct Words: Decodable, Sendable {
    public let id: SectionID
    public let name, about: String
    public let whenOff: String?
  }

  struct Rules: Decodable, Sendable {
    let sections: [Words]
    let favorites: Favorite.Rules
    let recents: Int
    let dashboardHost: String
  }

  public struct Section: Codable, Sendable, Hashable, Identifiable {
    public let id: SectionID
    public let on: Bool

    public init(id: SectionID, on: Bool) {
      self.id = id
      self.on = on
    }

    public var about: String { on ? id.words.about : id.words.whenOff ?? id.words.about }
  }

  public static var standard: [Section] { sections(nil) }

  public static func sections(_ value: [JSONValue]?) -> [Section] {
    var seen = Set<SectionID>()
    let saved = (value ?? []).compactMap { item -> Section? in
      guard let id = item.object?["id"]?.string.flatMap(SectionID.init(rawValue:)),
        let on = item.object?["on"]?.bool, seen.insert(id).inserted
      else { return nil }

      return Section(id: id, on: on)
    }

    return saved + Contract.shared.newTab.sections.filter { !seen.contains($0.id) }.map { Section(id: $0.id, on: true) }
  }
}
