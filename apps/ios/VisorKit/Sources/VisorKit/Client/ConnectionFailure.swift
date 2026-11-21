import Foundation

extension VisorError {
  /// What kind of failure it was, so a screen can say more than the words: the phone has no network,
  /// Visor can't be reached, its certificate isn't trusted, or Visor answered with an error.
  public enum Kind: Sendable, Equatable {
    case server, offline, unreachable, untrusted
  }

  /// A failed request in words for the owner, or nil when it was cancelled, as when its screen
  /// closed, which isn't worth a word. `host` is the Visor it was for.
  public static func reaching(_ host: String, failed error: any Error) -> VisorError? {
    if error is CancellationError { return nil }

    if let error = error as? VisorError { return error }

    guard let error = error as? URLError else {
      return VisorError(status: 0, message: error.localizedDescription)
    }

    switch error.code {
    case .cancelled:
      return nil
    case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff, .callIsActive:
      return offline
    case .cannotFindHost, .dnsLookupFailed:
      return unreachable(host, private: true)
    case .secureConnectionFailed, .serverCertificateHasBadDate, .serverCertificateUntrusted,
      .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .clientCertificateRejected,
      .clientCertificateRequired:
      return VisorError(
        status: 0,
        message: "\(host)'s certificate isn't one this phone trusts. Pair again from Add a phone in Visor's Settings.",
        kind: .untrusted)
    default:
      return unreachable(host)
    }
  }

  public static let offline = VisorError(status: 0, message: "This phone is offline.", kind: .offline)

  /// Visor at `host` didn't answer. A private address is most likely reached over a VPN, so it says
  /// to check that.
  public static func unreachable(_ host: String, private: Bool? = nil) -> VisorError {
    let vpn = `private` ?? isPrivate(host)
    let hint = vpn ? " If you reach it over a VPN, check the VPN is connected." : ""

    return VisorError(status: 0, message: "Can't reach \(host).\(hint)", kind: .unreachable)
  }

  /// What Visor answered with an error status: its own words for a request it turned down, and
  /// what broke on its side, with the status, for one it couldn't serve.
  static func answered(_ status: Int, message: String?, host: String) -> VisorError {
    guard status >= 500 else {
      return VisorError(
        status: status, message: message ?? HTTPURLResponse.localizedString(forStatusCode: status).capitalized)
    }

    let detail = message.map { ": \($0)" } ?? "."

    return VisorError(status: status, message: "Visor on \(host) had a problem (\(status))\(detail)")
  }

  /// An address only a home network or a VPN reaches: a `.local` or Tailscale name, a name with no
  /// domain, or a private, shared (CGNAT, as Tailscale uses) or unique local IP address.
  static func isPrivate(_ host: String) -> Bool {
    let host = host.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))

    if host.hasSuffix(".local") || host.hasSuffix(".ts.net") { return true }

    if host.contains(":") { return host.hasPrefix("fc") || host.hasPrefix("fd") }

    let octets = host.split(separator: ".").map { Int($0) }

    guard octets.count == 4, let a = octets[0], let b = octets[1] else {
      return !host.contains(".") && host != "localhost"
    }

    return a == 10 || (a == 172 && (16...31).contains(b)) || (a == 192 && b == 168)
      || (a == 100 && (64...127).contains(b))
  }
}
