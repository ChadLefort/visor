import Foundation

public struct NewTabPage: Decodable, Sendable, Hashable {
  public struct Item: Codable, Sendable, Hashable, Identifiable {
    public let url, title, address: String
    public let icon: String?

    public var id: String { url }

    public init(url: String, title: String, icon: String? = nil) {
      let title = title.trimmingCharacters(in: .whitespacesAndNewlines)

      self.url = url
      self.title = title.isEmpty ? Self.short(url) : title
      address = Self.short(url)
      self.icon = icon
    }

    static func short(_ url: String) -> String {
      Favorite.samePage(url.replacing(/^https?:\/{2}/.ignoresCase(), with: ""))
    }

    public var page: Favorite { Favorite(url: url, title: title, icon: icon) }
  }

  public struct Card: Decodable, Sendable, Hashable, Identifiable {
    public let id, key, title: String
    public fileprivate(set) var items: [Item]
  }

  public struct Group: Decodable, Sendable, Hashable, Identifiable {
    public let id: NewTab.SectionID
    public let items: [Item]
    public let cards: [Card]
    public let dashboard: String?

    public var pages: [Item] { items + cards.flatMap(\.items) }
  }

  public struct Content: Sendable {
    public let sections: [NewTab.Section]
    public let favorites: [Favorite]
    public let sites: [Site]?
    public let recents: [Item]
    public let query: String

    public init(
      sections: [NewTab.Section], favorites: [Favorite], sites: [Site]?, recents: [Item], query: String
    ) {
      self.sections = sections
      self.favorites = favorites
      self.sites = sites
      self.recents = recents
      self.query = query
    }
  }

  public let groups: [Group]
  public let first: Item?
  public let noServers: Bool

  public init(_ content: Content) {
    let words = Self.words(content.query)
    let servers = Servers(content.sites ?? [])
    let on = content.sections.filter(\.on).map(\.id)
    let shown = content.sites == nil ? Array(on.prefix { !NewTab.SectionID.servers.contains($0) }) : on

    groups = shown.map { id in
      switch id {
      case .favorites:
        let items = content.favorites.map {
          Item(url: $0.url, title: $0.title, icon: servers.icon(of: $0.url) ?? $0.icon)
        }

        return Group(id: id, items: items.filter { $0.matches(words) }, cards: [], dashboard: nil)
      case .proxied:
        return Group(id: id, items: [], cards: servers.cards(words), dashboard: servers.dashboard?.localUrl)
      case .localhost:
        let items = Self.oncePerPage(servers.local + (on.contains(.proxied) ? [] : servers.byPort))

        return Group(id: id, items: items.filter { $0.matches(words) }, cards: [], dashboard: nil)
      case .recent:
        let items = content.recents.filter { $0.matches(words) }.prefix(Contract.shared.newTab.recents)

        return Group(id: id, items: Array(items), cards: [], dashboard: nil)
      }
    }
    .filter { !$0.pages.isEmpty }

    first = groups.first?.pages.first
    noServers =
      content.sites != nil && servers.none && words.isEmpty && !NewTab.SectionID.servers.isDisjoint(with: on)
  }

  private static func oncePerPage(_ items: [Item]) -> [Item] {
    var seen: Set<String> = []

    return items.filter { seen.insert(Favorite.samePage($0.url)).inserted }
  }

  private static func words(_ query: String) -> [String] {
    query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      .replacing(/^https?:\/{2}/, with: "")
      .split(whereSeparator: \.isWhitespace)
      .map(String.init)
  }
}

extension NewTabPage.Item {
  fileprivate func matches(_ words: [String], under card: String = "") -> Bool {
    let text = [card, title, address].joined(separator: " ").lowercased()

    return words.allSatisfy(text.contains)
  }
}

private struct Servers {
  private struct Place {
    let id, key, title, service: String
  }

  let dashboard: Site?
  private let running, direct, proxied: [Site]

  init(_ sites: [Site]) {
    let running = sites.filter(\.running)
    let dashboard = running.first { Self.host($0) == Contract.shared.newTab.dashboardHost }
    let servers = running.filter { $0 != dashboard }

    self.running = running
    self.dashboard = dashboard
    proxied = servers.filter { Self.host($0).hasSuffix(".localhost") }
    direct = servers.filter { !Self.host($0).hasSuffix(".localhost") }
  }

  var none: Bool { direct.isEmpty && proxied.isEmpty }

  var local: [NewTabPage.Item] {
    direct.map { site in
      let title = site.title.trimmingCharacters(in: .whitespacesAndNewlines)

      return NewTabPage.Item(
        url: site.localUrl, title: title.isEmpty ? site.owner?.service ?? "" : title, icon: site.icon)
    }
  }

  var byPort: [NewTabPage.Item] {
    proxied.map { site in
      let place = Self.place(of: site)
      let name = place.key.isEmpty ? place.title : place.key

      return NewTabPage.Item(
        url: site.port.map { "http://localhost:\($0)/" } ?? site.localUrl,
        title: name == place.service ? name : "\(name) \(place.service)", icon: site.icon)
    }
  }

  func icon(of url: String) -> String? {
    running.first { Favorite.samePage($0.localUrl) == Favorite.samePage(url) }?.icon
  }

  func cards(_ words: [String]) -> [NewTabPage.Card] {
    var cards: [NewTabPage.Card] = []

    for site in proxied {
      let place = Self.place(of: site)
      let item = NewTabPage.Item(url: site.localUrl, title: place.service, icon: site.icon)

      if let at = cards.firstIndex(where: { $0.id == place.id }) {
        cards[at].items.append(item)
      } else {
        cards.append(NewTabPage.Card(id: place.id, key: place.key, title: place.title, items: [item]))
      }
    }

    return cards.compactMap { card in
      var kept = card

      kept.items = card.items.filter { $0.matches(words, under: "\(card.key) \(card.title)") }

      return kept.items.isEmpty ? nil : kept
    }
  }

  private static func host(_ site: Site) -> String { URL(string: site.localUrl)?.host()?.lowercased() ?? "" }

  private static func place(of site: Site) -> Place {
    let host = host(site)
    let labels = host.replacing(/\.localhost$/, with: "").split(separator: ".").map(String.init)

    if let owner = site.owner {
      let prefix = "\(owner.key) · "

      return Place(
        id: owner.key, key: owner.key.hasPrefix("chat-") ? "" : owner.key,
        title: owner.label.hasPrefix(prefix) ? String(owner.label.dropFirst(prefix.count)) : owner.label,
        service: owner.service ?? labels.dropFirst().first ?? labels.first ?? "")
    }

    let workspace = labels.first ?? host

    guard labels.count > 1 else { return Place(id: workspace, key: "", title: workspace, service: workspace) }

    let project = labels.count > 2 ? labels[2] : ""

    return Place(id: "\(workspace).\(project)", key: workspace, title: project, service: labels[1])
  }
}
