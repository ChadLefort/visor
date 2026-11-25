import Foundation

/// Where the iPhone's error reports go, when Visor says they're on.
public struct ReportingTarget: Codable, Sendable, Equatable {
  public let dsn: String
  public let environment: String

  public init(dsn: String, environment: String) {
    self.dsn = dsn
    self.environment = environment
  }
}

/// What Visor says about error reports: whether this build can send them, whether the owner turned
/// them on, and where the iPhone's go. Visor decides, so the app never reads the environment itself.
public struct ErrorReportsStatus: Decodable, Sendable, Equatable {
  /// `unavailable`, `blocked`, `off` or `on`. Others are treated as off.
  public let state: String
  /// The environment variable that turned reports off, when `state` is `blocked`.
  public let variable: String?
  let environment: String?
  let dsn: Addresses?

  struct Addresses: Decodable, Sendable, Equatable {
    let ios: String?
  }

  public init(state: String, variable: String? = nil, environment: String? = nil, ios: String? = nil) {
    self.state = state
    self.variable = variable
    self.environment = environment
    self.dsn = ios.map { Addresses(ios: $0) }
  }

  /// Where to send, or nothing when reports are off or this build has no address for the iPhone.
  public var target: ReportingTarget? {
    guard state == "on", let address = dsn?.ios, let environment else { return nil }

    return ReportingTarget(dsn: address, environment: environment)
  }
}

struct ReportScrubRules: Decodable, Sendable {
  struct Rule: Decodable, Sendable {
    let pattern: String
    let replacement: String
  }

  let max: Int
  let rules: [Rule]
}

/// An error's message as it may leave the phone: the rules the web and the backend run, from
/// `contract.json`, so a report says the same thing whichever of them it came from.
public enum ErrorReportScrub {
  /// The message with quoted text, links, paths, file names and secrets taken out, cut short. A rule
  /// that doesn't read leaves nothing of the message, since the alternative is sending it whole.
  public static func message(_ text: String) -> String {
    let scrub = Contract.shared.errorReportScrub
    let rules = scrub.rules.compactMap { rule in Contract.regex(rule.pattern).map { ($0, rule.replacement) } }

    guard rules.count == scrub.rules.count else { return "[message removed]" }

    let scrubbed = rules.reduce(text) { text, rule in
      text.replacing(rule.0) { match in
        let group = match.output.count > 1 ? (match.output[1].substring.map(String.init) ?? "") : ""

        return rule.1.replacingOccurrences(of: "$1", with: group)
      }
    }

    return String(scrubbed.prefix(scrub.max))
  }
}

extension VisorClient {
  public func errorReports() async throws -> ErrorReportsStatus { try await get("/api/error-reports") }
}
