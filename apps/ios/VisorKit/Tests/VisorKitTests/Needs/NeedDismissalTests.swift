import Foundation
import Testing

@testable import VisorKit

@Test func aDismissalFromAnOlderServerStillLists() throws {
  let old = Data(#"{"key":"dismiss:1","mode":"dismiss","kind":"approval","label":"TEST-1","title":"Banner"}"#.utf8)
  let dismissal = try JSONDecoder().decode(NeedDismissal.self, from: old)

  #expect(dismissal.title == "Banner")
  #expect(dismissal.status == "Dismissed")
}

@Test func aTimedDismissalShowsItsDayWhereThePhoneIs() throws {
  let sent = Data(
    #"{"key":"dismiss:1","kind":"approval","title":"Banner","lead":"Approve","status":"Dismissed until","until":"2026-11-10T03:00:00.000Z"}"#
      .utf8)
  let dismissal = try JSONDecoder().decode(NeedDismissal.self, from: sent)
  let newYork = try #require(TimeZone(identifier: "America/New_York"))
  let utc = try #require(TimeZone(identifier: "UTC"))

  #expect(dismissal.shownStatus(in: newYork) == "Dismissed until Nov 9")
  #expect(dismissal.shownStatus(in: utc) == "Dismissed until Nov 10")
}
