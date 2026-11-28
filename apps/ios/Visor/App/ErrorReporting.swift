import Foundation
import Sentry
import VisorKit

enum ErrorReporting {
  private static var active: ReportingTarget?

  /// What each signed-in client tells about a server failure, reported while reports are on.
  static let serverFailed: VisorClient.ServerFailed = { status, area in
    guard SentrySDK.isEnabled else { return }

    let failure = NSError(domain: "VisorServer", code: status)

    SentrySDK.capture(error: failure) { $0.setTag(value: area, key: "area") }
  }

  /// Reports run only while Visor says they're on, so one it can't reach stops them too.
  static func ask(_ client: VisorClient?) async {
    guard let client, let status = try? await client.errorReports() else { return stop() }

    apply(status)
  }

  static func apply(_ status: ErrorReportsStatus) {
    guard let target = status.target else { return stop() }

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
      options.enableUserInteractionTracing = false
      options.enableNetworkTracking = false
      options.enableCaptureFailedRequests = false
      options.enableAppHangTracking = false
      options.enableMetricKit = false
      options.enableSwizzling = false
      options.enableAutoBreadcrumbTracking = false
      options.enableNetworkBreadcrumbs = false
      options.attachScreenshot = false
      options.attachViewHierarchy = false
      options.maxBreadcrumbs = 0
      // Sentry gives each install a user id of its own, and a message can quote what it was doing.
      options.beforeSend = { event in
        event.user = nil
        event.serverName = nil
        event.context = event.context.map(ErrorReportScrub.contexts)
        event.extra = nil
        event.breadcrumbs = nil
        event.request = nil
        event.transaction = nil
        event.modules = nil
        event.message = event.message.map { SentryMessage(formatted: ErrorReportScrub.message($0.formatted)) }

        for exception in event.exceptions ?? [] { exception.value = exception.value.map(ErrorReportScrub.message) }

        return event
      }
    }
  }
}
