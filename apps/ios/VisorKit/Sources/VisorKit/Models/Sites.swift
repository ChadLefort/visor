import Foundation

/// A web server Visor lists for the phone, `SiteSchema` in `packages/shared/src/sites.ts`: where the
/// phone opens it while it runs, the computer's own address for it, and the conversation whose
/// worktree runs it.
public struct Site: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let title: String
  /// Where the phone opens it; nil once it stopped.
  public let address: URL?
  /// Its address on Visor's computer, like `http://localhost:5173`, which the phone shows but can't reach.
  public let localUrl: String
  public let running: Bool
  public let icon: String?
  public let owner: Owner?

  public init(
    id: String, title: String, address: URL?, localUrl: String, running: Bool, icon: String? = nil,
    owner: Owner? = nil
  ) {
    self.id = id
    self.title = title
    self.address = address
    self.localUrl = localUrl
    self.running = running
    self.icon = icon
    self.owner = owner
  }

  /// The conversation whose worktree runs it, how its row names that, and the worktree's service it
  /// is, like `web`, which the conversation's header names it by.
  public struct Owner: Codable, Sendable, Hashable {
    public let key: String
    public let label: String
    public let service: String?
  }

  /// What a conversation calls it: its worktree's service, like `web`, or else the page's title.
  public var name: String { owner?.service ?? title }

  /// The query item a mirrored site's address signs a device in with, once; `TICKET` in
  /// apps/app/src/server/sites/mirror.ts.
  static let ticket = "visor-site-ticket"

  /// Where `page`, one of this site's pages, is for anyone to open: its own address on Visor's
  /// computer when the phone reached it through Visor's mirror, and never with a sign-in ticket.
  public func shareable(_ page: URL) -> URL {
    var clean = page

    if var parts = URLComponents(url: page, resolvingAgainstBaseURL: false) {
      let kept = (parts.percentEncodedQueryItems ?? []).filter { $0.name != Self.ticket }

      parts.percentEncodedQueryItems = kept.isEmpty ? nil : kept
      clean = parts.url ?? page
    }

    let mirrored = address.map { $0.host() == page.host() && $0.port == page.port } ?? false

    guard mirrored, let local = URL(string: localUrl) else { return clean }

    return local.page(of: clean)
  }

  /// This site opened at `address`, one of its pages.
  public func at(_ address: URL) -> Site {
    Site(
      id: id, title: title, address: address, localUrl: localUrl, running: running, icon: icon, owner: owner)
  }

  /// An address the owner typed or pasted, opened as it is. One without a scheme is taken as https.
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
  /// The id Visor gives the site at `address`: its proxy name, or `localhost-<port>` for one on a
  /// port, `siteId` in packages/shared/src/sites.ts.
  public static func id(of address: String) -> String? {
    guard let url = URL(string: address), let host = url.host()?.lowercased() else { return nil }

    return loopback.contains(host) ? "localhost-\(url.port ?? (url.scheme == "https" ? 443 : 80))" : host
  }

  /// Whether its page looks like another Visor's, an agent's demo say: titled Visor at a local or
  /// private network address, `isVisorPage` in packages/shared/src/sites.ts.
  public var isVisor: Bool { title == Contract.shared.visorTitle && isLocal }

  // On this computer or its network: loopback, a `.localhost` or `.local` name, or a private IPv4
  // address written out in full, `isLocalHost` in packages/shared/src/sites.ts.
  fileprivate var isLocal: Bool {
    guard let host = URL(string: localUrl)?.host()?.lowercased() else { return false }

    return Self.loopback.contains(host) || host.hasSuffix(".localhost") || host.hasSuffix(".local")
      || Self.isPrivateIPv4(host)
  }

  private static func isPrivateIPv4(_ host: String) -> Bool {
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

  /// What a row calls it: its page's title, or its host where it has none.
  public var shownTitle: String {
    guard title.isEmpty else { return title }

    return URL(string: localUrl)?.host() ?? localUrl
  }

  /// The same site under the title its page gave, to remember it by.
  public func titled(_ title: String) -> Site {
    Site(
      id: id, title: title, address: address, localUrl: localUrl, running: running, icon: icon, owner: owner)
  }

  /// Where the phone opens `url` when it's on one of these sites, at the address the phone reaches it by
  /// or at its own address on Visor's computer: the site's address now, ticket and all, at `url`'s
  /// page. Nil for anything else, which opens as it is.
  public static func listed(_ url: URL, in sites: [Site]) -> (site: Site, address: URL)? {
    for site in sites where site.running {
      guard let address = site.address else { continue }

      if [address, URL(string: site.localUrl)].contains(where: { $0.map { sameServer($0, url) } ?? false }) {
        return (site, address.page(of: url))
      }
    }

    return nil
  }

  private static let loopback: Set<String> = ["localhost", "127.0.0.1", "::1", "[::1]"]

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
  /// The host and any port, as a site's address reads without its scheme.
  public var hostAndPort: String { (host() ?? "") + (port.map { ":\($0)" } ?? "") }

  /// This address at another one's page: its path, query and fragment, with this one's query first.
  /// What this one's query names replaces the page's, so a site's fresh ticket takes the place of the
  /// one an older address carried instead of joining it.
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

/// What Visor answers for its sites, `SitesSchema` in `packages/shared/src/sites.ts`.
public struct SiteList: Decodable, Sendable {
  public let sites: [Site]
  /// The ids of the servers Visor knows as APIs, which no list shows. Empty from a Visor too old to
  /// send them.
  public let apis: Set<String>
  /// Each running server's mirror origin by its local ones, like `http://localhost:3000`, for a page's
  /// calls to another of them. Empty from a Visor too old to send it.
  public let origins: [String: String]

  enum CodingKeys: String, CodingKey { case sites, apis, origins }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    sites = try container.decode([Site].self, forKey: .sites)
    apis = try container.decodeIfPresent(Set<String>.self, forKey: .apis) ?? []
    origins = try container.decodeIfPresent([String: String].self, forKey: .origins) ?? [:]
  }

  /// The sites opened lately and not running now, as Visor lists them now where it does, then the
  /// stopped ones it lists for their conversations, leaving out any Visor now knows as an API.
  public func stopped(recents: [Site]) -> [Site] {
    let running = Set(sites.filter(\.running).map(\.id))
    let recent = recents.filter { !running.contains($0.id) && !apis.contains($0.id) }
      .map { site in sites.first { $0.id == site.id } ?? site }

    return recent + sites.filter { !$0.running && !recent.map(\.id).contains($0.id) }
  }
}

extension VisorClient {
  /// The sites Visor finds on its computer, each with where the phone opens it, and where their
  /// servers are mirrored.
  public func siteList() async throws -> SiteList {
    try await get("/api/sites", as: SiteList.self)
  }
}

/// What Visor knew a site the phone opened to be: a site to open again, an API, or another Visor.
public enum SiteKind: String, Codable, Sendable {
  case app, api, visor

  /// What `site` is by Visor's answer. Without one only another Visor is known, by its page, and a
  /// site off this computer's network, which can't be one of its APIs.
  public static func of(_ site: Site, in list: SiteList?) -> SiteKind? {
    if site.isVisor { return .visor }

    guard let list else { return site.isLocal ? nil : .app }

    let ids = [site.id] + (Site.id(of: site.localUrl).map { [$0] } ?? [])

    return ids.contains(where: list.apis.contains) ? .api : .app
  }
}

/// A site this iPhone opened, with what Visor knew it to be; no kind until an answer said.
public struct RecentSite: Codable, Sendable, Hashable, Identifiable {
  public let site: Site
  public let kind: SiteKind?

  public var id: String { site.id }

  public init(site: Site, kind: SiteKind?) {
    self.site = site
    self.kind = kind
  }

  // Saved beside the site's own fields, so a list saved before kinds still reads.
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
  /// The ones to list: never one known as an API or another Visor. One not known yet lists until an
  /// answer says, unless its page is another Visor's.
  public var apps: [Site] { filter { $0.kind == .app || ($0.kind == nil && !$0.site.isVisor) }.map(\.site) }
}

/// The sites this iPhone opened lately, newest first, each as it was last seen.
public struct SiteRecents {
  static let limit = 20

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults = .standard, key: String) {
    self.defaults = defaults
    self.key = key
  }

  // A list this build can't read starts again empty; the next site opened saves over it.
  public func load() -> [RecentSite] {
    defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([RecentSite].self, from: $0) } ?? []
  }

  /// Puts `site` first as `kind`, which may be nil before Visor answers.
  @discardableResult
  public func remember(_ site: Site, as kind: SiteKind?) -> [RecentSite] {
    let saved = load()
    let known = saved.first { $0.id == site.id }.map { $0.known(as: kind) } ?? kind

    return save([RecentSite(site: site, kind: known)] + saved.filter { $0.id != site.id })
  }

  /// Gives each site the kind `list` says, so the ones it knows as APIs or other Visors go for good.
  @discardableResult
  public func classify(with list: SiteList) -> [RecentSite] {
    save(load().map { RecentSite(site: $0.site, kind: $0.known(as: SiteKind.of($0.site, in: list))) })
  }

  @discardableResult
  public func forget(_ id: String) -> [RecentSite] { save(load().filter { $0.id != id }) }

  public func forget() { defaults.removeObject(forKey: key) }

  private func save(_ sites: [RecentSite]) -> [RecentSite] {
    let kept = Array(sites.prefix(Self.limit))

    // Strings, URLs and flags always encode.
    if let data = try? JSONEncoder().encode(kept) { defaults.set(data, forKey: key) }

    return kept
  }
}
