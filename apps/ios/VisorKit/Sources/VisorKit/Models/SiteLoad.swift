import Foundation

public struct SiteLoadFailure: Equatable, Sendable {
  public let message: String
  /// Whether iOS may be keeping Visor off the local network, which Settings turns back on.
  public let localNetwork: Bool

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

    return host.hasSuffix(".local") || Site.isPrivateIPv4(host)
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
