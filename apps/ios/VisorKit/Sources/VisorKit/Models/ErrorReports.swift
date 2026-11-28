import Foundation

public struct ReportingTarget: Codable, Sendable, Equatable {
  public let dsn: String
  public let environment: String

  public init(dsn: String, environment: String) {
    self.dsn = dsn
    self.environment = environment
  }
}

public struct ErrorReportsStatus: Decodable, Sendable, Equatable {
  public enum State: OpenEnum, Sendable, Hashable {
    case unavailable, blocked, off, on
    case unknown(String)

    public init?(rawValue: String) {
      switch rawValue {
      case "unavailable": self = .unavailable
      case "blocked": self = .blocked
      case "off": self = .off
      case "on": self = .on
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .unavailable: "unavailable"
      case .blocked: "blocked"
      case .off: "off"
      case .on: "on"
      case .unknown(let raw): raw
      }
    }
  }

  public static var offVariables: [String] { Contract.shared.errorReportingOffVariables }

  public let state: State
  public let variable: String?
  let environment: String?
  let dsn: Addresses?

  struct Addresses: Decodable, Sendable, Equatable {
    let ios: String?
  }

  public init(state: State, variable: String? = nil, environment: String? = nil, ios: String? = nil) {
    self.state = state
    self.variable = variable
    self.environment = environment
    self.dsn = ios.map { Addresses(ios: $0) }
  }

  public var target: ReportingTarget? {
    guard state == .on, let address = dsn?.ios, let environment else { return nil }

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
  let contexts: [String]
}

/// What the error report settings promise, the same words the web shows.
public struct ErrorReportFacts: Decodable, Sendable {
  public let has: [String]
  public let never: [String]
  public let unavailable: String
  public let canStop: String
  let blocked: String

  public static var shared: ErrorReportFacts { Contract.shared.errorReportFacts }

  public func blocked(by variable: String) -> String {
    blocked.replacingOccurrences(of: "{variable}", with: variable)
  }
}

public enum ErrorReportScrub {
  /// Fails closed if any scrub regex fails to compile so an unscrubbed message is never sent.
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

  /// Only the event contexts web and backend reports keep; Sentry adds the device, app and locale here.
  public static func contexts<Value>(_ contexts: [String: Value]) -> [String: Value] {
    contexts.filter { Contract.shared.errorReportScrub.contexts.contains($0.key) }
  }
}

extension VisorClient {
  public func errorReports() async throws -> ErrorReportsStatus { try await get("/api/error-reports") }
}
