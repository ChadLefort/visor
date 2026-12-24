import Foundation

public struct PageOrigin: Codable, Hashable, Sendable {
  private let scheme: String
  // oxlint-disable-next-line visor/comments -- Chromium gives a host in its ASCII form, and decoding it would let one site look like another
  /// The host as Chromium gives it, never decoded, and the port unless it's the usual one.
  public let name: String

  public init?(_ address: String) {
    guard let parts = URLComponents(string: address), let scheme = parts.scheme?.lowercased(),
      let host = parts.encodedHost?.lowercased(), !host.isEmpty,
      scheme == "https" || scheme == "http" && Self.isThisComputer(host)
    else { return nil }

    let port = parts.port.flatMap { $0 == (scheme == "https" ? 443 : 80) ? nil : ":\($0)" }

    self.scheme = scheme
    name = host + (port ?? "")
  }

  private static func isThisComputer(_ host: String) -> Bool {
    ["localhost", "127.0.0.1", "[::1]"].contains(host) || host.hasSuffix(".localhost")
  }
}
