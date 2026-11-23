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

  /// The conversation whose worktree runs it, and how its row names that.
  public struct Owner: Codable, Sendable, Hashable {
    public let key: String
    public let label: String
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

struct SiteList: Decodable {
  let sites: [Site]
}

extension VisorClient {
  /// The sites Visor finds on its computer, each with where the phone opens it.
  public func sites() async throws -> [Site] {
    try await get("/api/sites", as: SiteList.self).sites
  }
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
  public func load() -> [Site] {
    defaults.data(forKey: key).flatMap { try? JSONDecoder().decode([Site].self, from: $0) } ?? []
  }

  @discardableResult
  public func remember(_ site: Site) -> [Site] {
    let sites = Array(([site] + load().filter { $0.id != site.id }).prefix(Self.limit))

    // Strings, URLs and flags always encode.
    if let data = try? JSONEncoder().encode(sites) { defaults.set(data, forKey: key) }

    return sites
  }

  public func forget() { defaults.removeObject(forKey: key) }
}
