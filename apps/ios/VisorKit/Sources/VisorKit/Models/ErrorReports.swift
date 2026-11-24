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

extension VisorClient {
  public func errorReports() async throws -> ErrorReportsStatus { try await get("/api/error-reports") }
}
