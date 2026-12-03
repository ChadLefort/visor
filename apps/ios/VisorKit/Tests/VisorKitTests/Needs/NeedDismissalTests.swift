import Foundation
import Testing

@testable import VisorKit

@Test func aDismissalFromAnOlderServerStillLists() throws {
  let old = Data(#"{"key":"dismiss:1","mode":"dismiss","kind":"approval","label":"TEST-1","title":"Banner"}"#.utf8)
  let dismissal = try JSONDecoder().decode(NeedDismissal.self, from: old)

  #expect(dismissal.title == "Banner")
  #expect(dismissal.status == "Dismissed")
}
