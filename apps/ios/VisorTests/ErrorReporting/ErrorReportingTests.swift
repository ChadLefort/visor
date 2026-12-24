import Sentry
import Testing
import VisorKit

@testable import Visor

@MainActor
@Test func aReportSaysNothingAboutTheScreensThatWereOpen() throws {
  let options = Options()

  ErrorReporting.configure(options, for: ReportingTarget(dsn: "https://key@sentry.example.test/1", environment: "test"))

  let crumb = Breadcrumb(level: .info, category: "navigation")
  let event = Event()

  event.breadcrumbs = [crumb]
  event.transaction = "Settings"

  let sent = try #require(options.beforeSend?(event))

  #expect(options.maxBreadcrumbs == 0)
  #expect(options.beforeBreadcrumb?(crumb) == nil)
  #expect(sent.breadcrumbs == nil)
  #expect(sent.transaction == nil)
}
