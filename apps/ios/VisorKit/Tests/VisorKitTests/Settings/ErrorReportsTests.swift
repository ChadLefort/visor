import Foundation
import Testing

@testable import VisorKit

private func status(_ json: String) throws -> ErrorReportsStatus {
  try JSONDecoder().decode(ErrorReportsStatus.self, from: Data(json.utf8))
}

@Test func eachAppSendsToItsOwnAddress() throws {
  let on = try status(
    #"{"state":"on","release":"visor@1","environment":"production","dsn":{"ios":"https://i@o.ingest.sentry.io/2","mac":"https://m@o.ingest.sentry.io/3"}}"#
  )

  #expect(on.target(for: .ios) == ReportingTarget(dsn: "https://i@o.ingest.sentry.io/2", environment: "production"))
  #expect(on.target(for: .mac) == ReportingTarget(dsn: "https://m@o.ingest.sentry.io/3", environment: "production"))
}

@Test func anAppWithNoAddressOfItsOwnSendsNothing() throws {
  let phoneOnly = try status(
    #"{"state":"on","release":"visor@1","environment":"production","dsn":{"ios":"https://i@o.ingest.sentry.io/2"}}"#)

  #expect(phoneOnly.target(for: .mac) == nil)
}

@Test(arguments: [
  #"{"state":"off"}"#, #"{"state":"unavailable"}"#, #"{"state":"blocked","variable":"DO_NOT_TRACK"}"#,
  #"{"state":"something new"}"#,
])
private func staysOffWhenVisorDoesNotSayOn(_ json: String) throws {
  #expect(try status(json).target(for: .ios) == nil)
  #expect(try status(json).target(for: .mac) == nil)
}

@Test func keepsUnknownErrorReportStatesForwardCompatible() throws {
  let future = try status(#"{"state":"something new"}"#)

  #expect(future.state == .unknown("something new"))
  #expect(future.target(for: .ios) == nil)
}
