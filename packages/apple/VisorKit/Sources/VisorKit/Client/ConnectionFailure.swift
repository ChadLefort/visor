import Foundation

extension VisorError {
  public enum Kind: Sendable, Equatable {
    case server, offline, unreachable, untrusted
  }

  public var lostConnection: Bool { kind == .offline || kind == .unreachable }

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
        message: untrusted(host),
        kind: .untrusted)
    default:
      return unreachable(host)
    }
  }

  #if os(macOS)
    public static let offline = VisorError(status: 0, message: "This Mac is offline.", kind: .offline)

    private static func untrusted(_ host: String) -> String { "\(host)'s certificate isn't one this Mac trusts." }
  #else
    public static let offline = VisorError(status: 0, message: "This phone is offline.", kind: .offline)

    private static func untrusted(_ host: String) -> String {
      "\(host)'s certificate isn't one this phone trusts. Pair again from Add a phone in Visor's Settings."
    }
  #endif

  public static func unreachable(_ host: String, private: Bool? = nil) -> VisorError {
    let vpn = `private` ?? isPrivate(host)
    let hint = vpn ? " If you reach it over a VPN, check the VPN is connected." : ""

    return VisorError(status: 0, message: "Can't reach \(host).\(hint)", kind: .unreachable)
  }

  static func answered(_ status: Int, message: String?, code: String? = nil, host: String) -> VisorError {
    guard status >= 500 else {
      return VisorError(
        status: status, message: message ?? HTTPURLResponse.localizedString(forStatusCode: status).capitalized,
        code: code)
    }

    let detail = message.map { ": \($0)" } ?? "."

    return VisorError(status: status, message: "Visor on \(host) had a problem (\(status))\(detail)", code: code)
  }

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
