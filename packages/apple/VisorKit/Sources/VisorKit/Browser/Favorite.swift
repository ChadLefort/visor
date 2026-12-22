import Foundation

public struct Favorite: Codable, Sendable, Hashable, Identifiable {
  struct Rules: Decodable, Sendable {
    let most, title, address: Int
  }

  public let url, title: String
  public let icon: String?

  public var id: String { url }

  public init(url: String, title: String, icon: String? = nil) {
    self.url = url
    self.title = title
    self.icon = icon
  }

  private static var rules: Rules { Contract.shared.newTab.favorites }

  public static var most: Int { rules.most }

  public static func saved(_ value: [JSONValue]?) -> [Favorite] {
    var pages = Set<String>()
    let favorites = (value ?? []).compactMap { item -> Favorite? in
      guard let fields = item.object, let url = fields["url"]?.string, opens(url),
        let title = fields["title"]?.string, title.utf16.count <= rules.title
      else { return nil }

      if let icon = fields["icon"], !(icon.string.map(opens) ?? false) { return nil }

      return Favorite(url: url, title: title, icon: fields["icon"]?.string)
    }
    .filter { pages.insert(samePage($0.url)).inserted }

    return Array(favorites.prefix(rules.most))
  }

  public static func holds(_ favorites: [Favorite], _ url: String) -> Bool {
    favorites.contains { samePage($0.url) == samePage(url) }
  }

  public static func toggled(_ favorites: [Favorite], _ page: Favorite) -> [Favorite]? {
    if holds(favorites, page.url) { return favorites.filter { samePage($0.url) != samePage(page.url) } }

    guard opens(page.url), favorites.count < rules.most else { return nil }

    let title = page.title.trimmingCharacters(in: .whitespacesAndNewlines)
    let added = Favorite(
      url: page.url, title: String(decoding: title.utf16.prefix(rules.title), as: UTF16.self),
      icon: page.icon.flatMap { opens($0) ? $0 : nil })

    return favorites + [added]
  }

  static func samePage(_ address: String) -> String {
    address.hasSuffix("/") ? String(address.dropLast()) : address
  }

  private static func opens(_ address: String) -> Bool {
    address.utf16.count <= rules.address
      && address.prefixMatch(of: /https?:\/\/[^\s\/?#]/.ignoresCase()) != nil
  }
}
