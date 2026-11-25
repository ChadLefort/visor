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

  /// Asks Visor what to do, at sign-in and whenever the app comes forward, so turning reports off
  /// anywhere stops this phone too. A Visor that can't be reached leaves the last answer standing.
  static func ask(_ client: VisorClient?) async {
    guard let client, let status = try? await client.errorReports() else { return }

    apply(status)
  }

  /// Follows what Visor just said: starts for `on`, and for anything else stops and forgets.
  static func apply(_ status: ErrorReportsStatus) {
    guard let target = status.target else { return stop() }

    UserDefaults.standard.set(try? JSONEncoder().encode(target), forKey: AppPreferences.errorReportsTarget)
    start(target)
  }

  /// Stops sending and forgets the last answer, as on signing out: the next sign-in asks again.
  static func stop() {
    UserDefaults.standard.removeObject(forKey: AppPreferences.errorReportsTarget)
    SentrySDK.close()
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
      // Sentry gives each install a user id of its own, and a message can quote what it was doing.
      options.beforeSend = { event in
        event.user = nil
        event.serverName = nil
        event.message = event.message.map { SentryMessage(formatted: ErrorReportScrub.message($0.formatted)) }

        for exception in event.exceptions ?? [] { exception.value = exception.value.map(ErrorReportScrub.message) }

        return event
      }
    }
  }
}
