import Foundation
import OSLog
import Synchronization

public struct DiagnosticFailure: Sendable, Equatable {
  public let category: Log.Category
  public let area: String
  public let kind: String
  public let code: Int
  public let message: String

  public init(category: Log.Category, area: String, kind: String, code: Int = 0, message: String) {
    self.category = category
    self.area = area
    self.kind = kind
    self.code = code
    self.message = message
  }
}

public struct DiagnosticBreadcrumb: Sendable, Equatable {
  public let category: Log.Category
  public let message: String
  public let data: [String: String]

  public init(category: Log.Category, message: String, data: [String: String] = [:]) {
    self.category = category
    self.message = message
    self.data = data
  }
}

public enum Diagnostics {
  public typealias FailureSink = @Sendable (DiagnosticFailure) -> Void
  public typealias BreadcrumbSink = @Sendable (DiagnosticBreadcrumb) -> Void

  private struct Sinks: Sendable {
    var onFailure: FailureSink?
    var onBreadcrumb: BreadcrumbSink?
  }

  private static let sinks = Mutex(Sinks())

  public static func configure(onFailure: FailureSink?, onBreadcrumb: BreadcrumbSink?) {
    sinks.withLock {
      $0.onFailure = onFailure
      $0.onBreadcrumb = onBreadcrumb
    }
  }

  public static func recordFailure(
    category: Log.Category, area: String, kind: String, code: Int = 0, message: String
  ) {
    Log.logger(category).error(
      "[\(area, privacy: .public)] \(kind, privacy: .public): \(message, privacy: .public)")

    let sink = sinks.withLock(\.onFailure)

    sink?(DiagnosticFailure(category: category, area: area, kind: kind, code: code, message: message))
  }

  public static func recordError(
    _ error: any Error, category: Log.Category, area: String, context: String? = nil
  ) {
    if error is CancellationError { return }

    let kind = Log.errorType(error)
    let code = Log.errorCode(error)
    let detail = context.map { "\($0) (\(kind))" } ?? kind

    if let visor = error as? VisorError, visor.lostConnection {
      return Log.logger(category).info("[\(area, privacy: .public)] \(detail, privacy: .public)")
    }

    recordFailure(category: category, area: area, kind: kind, code: code, message: detail)
  }

  public static func breadcrumb(
    _ category: Log.Category, _ message: String, data: [String: String] = [:]
  ) {
    if data.isEmpty {
      Log.logger(category).info("\(message, privacy: .public)")
    } else {
      let summary = data.keys.sorted().map { "\($0)=\(data[$0] ?? "")" }.joined(separator: " ")

      Log.logger(category).info("\(message, privacy: .public) \(summary, privacy: .public)")
    }

    let sink = sinks.withLock(\.onBreadcrumb)

    sink?(DiagnosticBreadcrumb(category: category, message: message, data: data))
  }
}
