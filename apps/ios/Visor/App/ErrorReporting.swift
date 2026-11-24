import Foundation
import Sentry
import VisorKit

/// Runs Sentry in the app while Visor says error reports are on, and not otherwise. Visor decides,
/// the app remembers its last answer, and nothing starts without one.
enum ErrorReporting {
  /// At launch, from the last answer, so a crash that happens while launching still gets reported.
  static func resume() {
    VisorClient.serverFailed = { status, area in
      guard SentrySDK.isEnabled else { return }

      let failure = NSError(domain: "VisorServer", code: status)

      SentrySDK.capture(error: failure) { $0.setTag(value: area, key: "area") }
    }

    guard
      let saved = UserDefaults.standard.data(forKey: AppPreferences.errorReportsTarget),
      let target = try? JSONDecoder().decode(ReportingTarget.self, from: saved)
    else { return }

    start(target)
  }

  /// Follows what Visor just said: starts for `on`, and for anything else stops and forgets.
  static func apply(_ status: ErrorReportsStatus) {
    if let target = status.target {
      UserDefaults.standard.set(try? JSONEncoder().encode(target), forKey: AppPreferences.errorReportsTarget)
      start(target)
    } else {
      UserDefaults.standard.removeObject(forKey: AppPreferences.errorReportsTarget)
      SentrySDK.close()
    }
  }

  /// Crashes and errors only: no performance tracing, sessions, replay, screenshots, breadcrumbs or
  /// failed-request capture, and nothing about the person.
  private static func start(_ target: ReportingTarget) {
    guard !SentrySDK.isEnabled else { return }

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
    }
  }
}
