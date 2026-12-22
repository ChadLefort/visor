import Foundation
import OSLog

public enum Log {
  public enum Category: String, CaseIterable, Sendable {
    case network = "Network"
    case stream = "Stream"
    case query = "Query"
    case auth = "Auth"
    case keychain = "Keychain"
    case navigation = "Navigation"
    case code = "Code"
    case terminal = "Terminal"
    case browser = "Browser"
    case push = "Push"
    case lifecycle = "Lifecycle"
    case localBackend = "LocalBackend"
    case diagnostics = "Diagnostics"
  }

  public static let subsystem: String = Bundle.main.bundleIdentifier ?? "com.visor.ios"

  public static let network = logger(.network)
  public static let stream = logger(.stream)
  public static let query = logger(.query)
  public static let auth = logger(.auth)
  public static let keychain = logger(.keychain)
  public static let navigation = logger(.navigation)
  public static let code = logger(.code)
  public static let terminal = logger(.terminal)
  public static let browser = logger(.browser)
  public static let push = logger(.push)
  public static let lifecycle = logger(.lifecycle)
  public static let localBackend = logger(.localBackend)
  public static let diagnostics = logger(.diagnostics)

  public static func logger(_ category: Category) -> Logger {
    Logger(subsystem: subsystem, category: category.rawValue)
  }

  /// Strips query strings, fragments, scheme, host and userinfo so tokens and secrets in URLs never reach logs.
  public static func safePath(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty else { return "/" }

    if trimmed.contains("://"), let components = URLComponents(string: trimmed) {
      let path = components.path

      return path.isEmpty ? "/" : path
    }

    let cutoff = trimmed.firstIndex { $0 == "?" || $0 == "#" } ?? trimmed.endIndex
    let path = String(trimmed[..<cutoff])

    return path.isEmpty ? "/" : path
  }

  public static func safePath(_ url: URL?) -> String {
    guard let url else { return "/" }

    let path = url.path

    return path.isEmpty ? "/" : path
  }

  /// Extracts the coarse API area (such as "tickets" or "auth") from a route path for issue grouping.
  public static func area(forPath raw: String) -> String {
    let parts = safePath(raw).split(separator: "/")

    guard let first = parts.first else { return "api" }

    if first == "api", parts.count > 1 { return String(parts[1]) }

    return String(first)
  }

  /// Returns a concise, privacy-safe classification for an error without leaking localized payloads.
  public static func errorType(_ error: any Error) -> String {
    if let visor = error as? VisorError {
      if visor.status > 0 { return "VisorError.\(visor.kind)(\(visor.status))" }

      return "VisorError.\(visor.kind)"
    }

    if let keychain = error as? KeychainRefused {
      return "KeychainRefused(\(keychain.status))"
    }

    if let urlError = error as? URLError {
      return "URLError(\(urlError.code.rawValue))"
    }

    if let decoding = error as? DecodingError {
      switch decoding {
      case .keyNotFound: return "DecodingError.keyNotFound"
      case .typeMismatch: return "DecodingError.typeMismatch"
      case .valueNotFound: return "DecodingError.valueNotFound"
      case .dataCorrupted: return "DecodingError.dataCorrupted"
      @unknown default: return "DecodingError.unknown"
      }
    }

    if error is CancellationError { return "CancellationError" }

    let nsError = error as NSError

    if nsError.domain != "Swift._SwiftObject" && !nsError.domain.isEmpty {
      return "\(nsError.domain)(\(nsError.code))"
    }

    return String(describing: type(of: error))
  }

  static func errorCode(_ error: any Error) -> Int {
    if let visor = error as? VisorError { return visor.status }
    if let keychain = error as? KeychainRefused { return Int(keychain.status) }
    if let urlError = error as? URLError { return urlError.code.rawValue }

    return (error as NSError).code
  }
}
