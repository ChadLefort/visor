import Foundation

/// Why a site's page didn't load, said for the owner: what failed, Foundation's domain and code for
/// it, and the host it was going to.
public struct SiteLoadFailure: Equatable, Sendable {
  public let message: String
  /// Whether iOS may be keeping Visor off the local network, which Settings turns back on.
  public let localNetwork: Bool

  /// How long a page may take to answer before the browser says it couldn't reach it.
  public static let timeout: Duration = .seconds(15)

  public init(_ error: NSError, url: URL?) {
    let host = url?.host() ?? "the site"
    let detail = "\(error.localizedDescription) (\(error.domain) \(error.code), \(host))"

    localNetwork = Self.isLocal(host) && Self.deniedLocally(error)
    message =
      localNetwork
      ? "Allow Visor on your local network in Settings › Privacy › Local Network. \(detail)" : detail
  }

  public init(untrusted host: String, because note: String) {
    message = "\(host)'s certificate isn't one Visor or this iPhone trusts. \(note)"
    localNetwork = false
  }

  public init(timedOutAt url: URL?) {
    message =
      "Couldn't reach \(url?.host() ?? "the site"): it didn't answer in \(Self.timeout.components.seconds) seconds."
    localNetwork = false
  }

  /// A name on this network or a private address, which iOS reaches only with Local Network allowed.
  public static func isLocal(_ host: String) -> Bool {
    let host = host.lowercased()

    if host.hasSuffix(".local") { return true }

    let parts = host.split(separator: ".").compactMap { Int($0) }

    guard parts.count == 4 else { return false }

    return parts[0] == 10 || (parts[0] == 172 && (16...31).contains(parts[1])) || (parts[0] == 192 && parts[1] == 168)
      || (parts[0] == 169 && parts[1] == 254)
  }

  // With Local Network off, iOS turns a connection away before it leaves the phone: the path says
  // so where it gives one, and otherwise the name doesn't resolve or the host can't be reached.
  private static let denied: Set<Int> = [
    NSURLErrorNotConnectedToInternet, NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost,
  ]

  private static func deniedLocally(_ error: NSError) -> Bool {
    let said = error.userInfo.values.contains { "\($0)".localizedCaseInsensitiveContains("local network prohibited") }

    return said || (error.domain == NSURLErrorDomain && denied.contains(error.code))
  }
}
