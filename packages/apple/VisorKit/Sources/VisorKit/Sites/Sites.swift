import Foundation

public struct Site: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  public let address: URL?
  public let localUrl: String
  public let running: Bool
  public let port: Int?
  public let icon: String?
  public let owner: Owner?

  public init(
    id: String, title: String, address: URL?, localUrl: String, running: Bool, port: Int? = nil,
    icon: String? = nil, owner: Owner? = nil
  ) {
    self.id = id
    self.title = title
    self.address = address
    self.localUrl = localUrl
    self.running = running
    self.port = port
    self.icon = icon
    self.owner = owner
  }

  public struct Owner: Codable, Sendable, Hashable {
    public let key: String
    public let label: String
    public let service: String?
  }

  public var name: String { owner?.service ?? title }

  static var ticket: String { Contract.shared.siteTicketParam }

  public func shareable(_ page: URL) -> URL {
    var clean = page

    if var parts = URLComponents(url: page, resolvingAgainstBaseURL: false) {
      let kept = (parts.percentEncodedQueryItems ?? []).filter { $0.name != Self.ticket }

      parts.percentEncodedQueryItems = kept.isEmpty ? nil : kept
      clean = parts.url ?? page
    }

    guard mirrors(page), let local = URL(string: localUrl) else { return clean }

    return local.page(of: clean)
  }

  public func mirrors(_ page: URL) -> Bool {
    guard let address, let local = URL(string: localUrl), !local.sameOrigin(as: address) else { return false }

    return address.host() == page.host() && address.port == page.port
  }

  public func at(_ address: URL) -> Site {
    Site(
      id: id, title: title, address: address, localUrl: localUrl, running: running, port: port, icon: icon,
      owner: owner)
  }

  public static func typed(_ text: String) -> Site? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let written = trimmed.contains("://") ? trimmed : "https://" + trimmed

    guard
      let url = URL(string: written), let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
      let host = url.host(), !host.isEmpty,
      // `mailto:chell@example.com` given https reads as a user at a host.
      url.user() == nil
    else { return nil }

    return Site(id: url.absoluteString, title: host, address: url, localUrl: url.absoluteString, running: false)
  }
}

extension Site {
  public static func id(of address: String) -> String? {
    guard let url = URL(string: address), let host = url.host()?.lowercased() else { return nil }

    return loopback.contains(host) ? "localhost-\(url.port ?? (url.scheme == "https" ? 443 : 80))" : host
  }

  public var isVisor: Bool { title == Contract.shared.visorTitle && isLocal }

  fileprivate var isLocal: Bool {
    URL(string: localUrl)?.host().map { Self.isLocalHost($0.lowercased()) } ?? false
  }

  static func isLocalHost(_ host: String) -> Bool {
    loopback.contains(host) || host.hasSuffix(".localhost") || host.hasSuffix(".local") || isPrivateIPv4(host)
  }

  static func isPrivateIPv4(_ host: String) -> Bool {
    let parts = host.split(separator: ".", omittingEmptySubsequences: false)
    // Each part a plain number, as the server's URL parser leaves one: no leading zero, at most 255.
    let numbers = parts.compactMap { part -> Int? in
      guard
        !part.isEmpty, part.allSatisfy({ $0.isASCII && $0.isNumber }), part == "0" || !part.hasPrefix("0"),
        let number = Int(part), number <= 255
      else { return nil }

      return number
    }

    guard parts.count == 4, numbers.count == 4 else { return false }

    return numbers[0] == 10 || (numbers[0] == 172 && (16...31).contains(numbers[1]))
      || (numbers[0] == 192 && numbers[1] == 168) || (numbers[0] == 169 && numbers[1] == 254)
  }

  public var shownTitle: String {
    guard title.isEmpty else { return title }

    return URL(string: localUrl)?.host() ?? localUrl
  }

  public func titled(_ title: String) -> Site {
    Site(
      id: id, title: title, address: address, localUrl: localUrl, running: running, icon: icon, owner: owner)
  }

  public static func listed(_ url: URL, in sites: [Site]) -> (site: Site, address: URL)? {
    for site in sites where site.running {
      guard let address = site.address else { continue }

      if [address, URL(string: site.localUrl)].contains(where: { $0.map { sameServer($0, url) } ?? false }) {
        return (site, address.page(of: url))
      }
    }

    return nil
  }

  private static let loopback = Set(Contract.shared.loopbackHosts)

  // A typed address may leave out its scheme and so its port, and loopback has several names.
  private static func sameServer(_ one: URL, _ other: URL) -> Bool {
    func host(_ url: URL) -> String? {
      url.host().map { loopback.contains($0.lowercased()) ? "localhost" : $0.lowercased() }
    }

    func port(_ url: URL) -> Int { url.port ?? (url.scheme == "https" ? 443 : 80) }

    guard let left = host(one), left == host(other) else { return false }

    return (one.port == nil && other.port == nil) || port(one) == port(other)
  }
}

extension URL {
  public var hostAndPort: String { (host() ?? "") + (port.map { ":\($0)" } ?? "") }

  /// Keeps this URL's query items first so a fresh ticket replaces an older one on `url`.
  public func page(of url: URL) -> URL {
    guard
      var parts = URLComponents(url: self, resolvingAgainstBaseURL: false),
      let page = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return self }

    let own = parts.queryItems ?? []
    let named = Set(own.map(\.name))
    let items = own + (page.queryItems ?? []).filter { !named.contains($0.name) }

    parts.percentEncodedPath = page.percentEncodedPath.isEmpty ? "/" : page.percentEncodedPath
    parts.queryItems = items.isEmpty ? nil : items
    parts.fragment = page.fragment

    return parts.url ?? self
  }
}

public struct SiteList: Decodable, Sendable {
  public let sites: [Site]
  /// Empty from a Visor too old to send `apis`.
  public let apis: Set<String>
  /// Empty from a Visor too old to send `origins`.
  public let origins: [String: String]

  enum CodingKeys: String, CodingKey { case sites, apis, origins }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    sites = try container.decode([Site].self, forKey: .sites)
    apis = try container.decodeIfPresent(Set<String>.self, forKey: .apis) ?? []
    origins = try container.decodeIfPresent([String: String].self, forKey: .origins) ?? [:]
  }

  /// The hosts Visor serves its sites from, whose certificates its own CA signs.
  public var mirrorHosts: Set<String> {
    Set(
      (sites.compactMap(\.address) + origins.values.compactMap(URL.init(string:))).compactMap {
        $0.host()?.lowercased()
      })
  }

  public func stopped(recents: [Site]) -> [Site] {
    let running = Set(sites.filter(\.running).map(\.id))
    let recent = recents.filter { !running.contains($0.id) && !apis.contains($0.id) }
      .map { site in sites.first { $0.id == site.id } ?? site }

    return recent + sites.filter { !$0.running && !recent.map(\.id).contains($0.id) }
  }
}

public enum SitesService {
  public static let list = Query<SiteList>.get(QueryKey("sites"), "/api/sites", saved: false)

  public static func reachable(_ link: URL, from client: VisorClient) async -> URL {
    guard let host = link.host()?.lowercased(), Site.isLocalHost(host), !client.server.isLoopback,
      let found = try? await list.run(on: client)
    else { return link }

    return Site.listed(link, in: found.sites)?.address ?? link
  }
}

public enum SiteKind: String, Codable, Sendable {
  case app, api, visor

  public static func of(_ site: Site, in list: SiteList?) -> SiteKind? {
    if site.isVisor { return .visor }

    guard let list else { return site.isLocal ? nil : .app }

    let ids = [site.id] + (Site.id(of: site.localUrl).map { [$0] } ?? [])

    return ids.contains(where: list.apis.contains) ? .api : .app
  }
}

public struct RecentSite: Codable, Sendable, Hashable, Identifiable {
  public let site: Site
  public let kind: SiteKind?

  public var id: String { site.id }

  public init(site: Site, kind: SiteKind?) {
    self.site = site
    self.kind = kind
  }

  // Saved beside the site's own fields.
  enum CodingKeys: String, CodingKey { case kind }

  public init(from decoder: any Decoder) throws {
    site = try Site(from: decoder)
    kind = try decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(SiteKind.self, forKey: .kind)
  }

  public func encode(to encoder: any Encoder) throws {
    try site.encode(to: encoder)

    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encodeIfPresent(kind, forKey: .kind)
  }

  // An API or another Visor stays hidden, even once Visor no longer knows it.
  fileprivate func known(as kind: SiteKind?) -> SiteKind? {
    self.kind == .api || self.kind == .visor ? self.kind : kind ?? self.kind
  }
}

extension [RecentSite] {
  public var apps: [Site] { filter { $0.kind == .app || ($0.kind == nil && !$0.site.isVisor) }.map(\.site) }
}

public struct SiteRecents {
  static let limit = 20

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults = .standard, key: String) {
    self.defaults = defaults
    self.key = key
  }

  public func load() -> [RecentSite] {
    defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([RecentSite].self, from: $0) } ?? []
  }

  @discardableResult
  public func remember(_ site: Site, as kind: SiteKind?) -> [RecentSite] {
    let saved = load()
    let known = saved.first { $0.id == site.id }.map { $0.known(as: kind) } ?? kind

    return save([RecentSite(site: site, kind: known)] + saved.filter { $0.id != site.id })
  }

  @discardableResult
  public func classify(with list: SiteList) -> [RecentSite] {
    save(load().map { RecentSite(site: $0.site, kind: $0.known(as: SiteKind.of($0.site, in: list))) })
  }

  @discardableResult
  public func forget(_ id: String) -> [RecentSite] { save(load().filter { $0.id != id }) }

  public func forget() { defaults.removeObject(forKey: key) }

  private func save(_ sites: [RecentSite]) -> [RecentSite] {
    let kept = Array(sites.prefix(Self.limit))

    if let data = try? JSONEncoder().encode(kept) { defaults.set(data, forKey: key) }

    return kept
  }
}
