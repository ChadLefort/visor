import Foundation
import Testing

@testable import VisorKit

private func status(_ json: String) throws -> ErrorReportsStatus {
  try JSONDecoder().decode(ErrorReportsStatus.self, from: Data(json.utf8))
}

@Test func sendsOnlyWhenVisorSaysOnAndNamesAnAddress() throws {
  let on = try status(
    #"{"state":"on","release":"visor@1","environment":"production","dsn":{"web":"https://w@o.ingest.sentry.io/1","ios":"https://i@o.ingest.sentry.io/2"}}"#
  )

  #expect(on.target == ReportingTarget(dsn: "https://i@o.ingest.sentry.io/2", environment: "production"))

  let noAddress = try status(
    #"{"state":"on","release":"visor@1","environment":"production","dsn":{"web":"https://w@o.ingest.sentry.io/1"}}"#)

  #expect(noAddress.target == nil)
}

@Test(arguments: [
  #"{"state":"off"}"#, #"{"state":"unavailable"}"#, #"{"state":"blocked","variable":"DO_NOT_TRACK"}"#,
  #"{"state":"something new"}"#,
])
private func staysOffWhenVisorDoesNotSayOn(_ json: String) throws {
  #expect(try status(json).target == nil)
}

@Test func keepsUnknownErrorReportStatesForwardCompatible() throws {
  let future = try status(#"{"state":"something new"}"#)

  #expect(future.state == .unknown("something new"))
  #expect(future.target == nil)
}
