import Foundation
import Sentry
import VisorKit

enum ErrorReporting {
  #if os(macOS)
    private static let app = ReportingApp.mac
  #else
    private static let app = ReportingApp.ios
  #endif
  private static var active: ReportingTarget?

  static let serverFailed: VisorClient.ServerFailed = { status, area in
    guard SentrySDK.isEnabled else { return }

    let failure = NSError(domain: "VisorServer", code: status)

    SentrySDK.capture(error: failure) { scope in
      scope.setTag(value: Log.Category.network.rawValue, key: "category")
      scope.setTag(value: area, key: "area")
      scope.setTag(value: "VisorError.server(\(status))", key: "kind")
      scope.setFingerprint([Log.Category.network.rawValue, area, "VisorError.server(\(status))"])
    }
  }

  /// Connects VisorKit's Diagnostics hooks to Sentry (no-op unless opted in and active).
  static func install() {
    Diagnostics.configure(
      onFailure: { failure in
        guard SentrySDK.isEnabled else { return }

        let scrubbed = ErrorReportScrub.message(failure.message)
        let error = NSError(
          domain: "Visor.\(failure.category.rawValue)",
          code: failure.code,
          userInfo: [NSLocalizedDescriptionKey: scrubbed]
        )

        SentrySDK.capture(error: error) { scope in
          scope.setTag(value: failure.category.rawValue, key: "category")
          scope.setTag(value: failure.area, key: "area")
          scope.setTag(value: failure.kind, key: "kind")
          scope.setFingerprint([failure.category.rawValue, failure.area, failure.kind])
        }
      },
      onBreadcrumb: { crumb in
        guard SentrySDK.isEnabled else { return }

        let entry = Breadcrumb(level: .info, category: crumb.category.rawValue)

        entry.message = ErrorReportScrub.message(crumb.message)

        for (key, value) in crumb.data {
          entry.setData(value: ErrorReportScrub.message(value), key: key)
        }

        SentrySDK.addBreadcrumb(entry)
      }
    )
  }

  /// Reports run only while Visor says they're on, so one it can't reach stops them too.
  static func ask(_ client: VisorClient?) async {
    guard let client, let status = try? await client.errorReports() else { return stop() }

    apply(status)
  }

  static func apply(_ status: ErrorReportsStatus) {
    guard let target = status.target(for: app) else { return stop() }

    start(target)
  }

  static func stop() {
    active = nil
    SentrySDK.close()
  }

  private static func start(_ target: ReportingTarget) {
    if SentrySDK.isEnabled {
      guard active != target else { return }

      SentrySDK.close()
    }

    active = target

    SentrySDK.start { options in
      options.dsn = target.dsn
      options.environment = target.environment
      options.sendDefaultPii = false
      options.sendClientReports = false
      options.enableAutoSessionTracking = false
      options.enableAutoPerformanceTracing = false
      options.enableNetworkTracking = false
      options.enableCaptureFailedRequests = false
      options.enableAppHangTracking = false
      options.enableMetricKit = false
      #if os(macOS)
        // oxlint-disable-next-line visor/comments -- AppKit ends the app on an uncaught exception with a bare trap
        // AppKit turns every uncaught exception into the same trap, so without its reason unrelated crashes read as
        // one. Sentry only sees the reason by swizzling.
        options.enableUncaughtNSExceptionReporting = true
        options.enableSwizzling = true
      #else
        options.enableSwizzling = false
      #endif
      options.enableAutoBreadcrumbTracking = false
      options.enableNetworkBreadcrumbs = false
      options.dropScreenCapture()
      options.maxBreadcrumbs = 30
      // Sentry gives each install a user id of its own, and a message can quote what it was doing.
      options.beforeSend = { event in
        event.user = nil
        event.serverName = nil
        event.context = event.context.map(ErrorReportScrub.contexts)
        event.extra = nil
        if let breadcrumbs = event.breadcrumbs {
          for crumb in breadcrumbs {
            crumb.message = crumb.message.map(ErrorReportScrub.message)
            if let data = crumb.data {
              for (key, value) in data {
                if let string = value as? String {
                  crumb.setData(value: ErrorReportScrub.message(string), key: key)
                }
              }
            }
          }
        }
        event.request = nil
        event.transaction = nil
        event.modules = nil
        event.message = event.message.map { SentryMessage(formatted: ErrorReportScrub.message($0.formatted)) }

        for exception in event.exceptions ?? [] { exception.value = exception.value.map(ErrorReportScrub.message) }

        dropFolders(from: event)

        return event
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- Sentry names each binary by its full path
  /// That path holds the account's name when the app is in a home folder.
  private static func dropFolders(from event: Event) {
    let name = { (path: String) in URL(filePath: path).lastPathComponent }
    let traces = (event.exceptions ?? []).map(\.stacktrace) + (event.threads ?? []).map(\.stacktrace)

    for image in event.debugMeta ?? [] { image.codeFile = image.codeFile.map(name) }

    for frame in traces.compactMap(\.self).flatMap(\.frames) { frame.package = frame.package.map(name) }
  }
}
