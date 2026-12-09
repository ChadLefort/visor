import Foundation
import Testing

@testable import VisorKit

struct ServersOverviewTests {
  @Test func decodesTheServerWordedNotices() throws {
    let json =
      #"{"connected":true,"range":"1h","systems":[],"notices":[{"system":"at1as0000000002","name":"atlas","text":"atlas's disk is 81% full: 206 of 254 GB."}]}"#
    let overview = try JSONDecoder().decode(ServersOverview.self, from: Data(json.utf8))

    let notice = try #require(overview.notices?.first)

    #expect(overview.notices?.count == 1)
    #expect(notice.system == "at1as0000000002")
    #expect(notice.name == "atlas")
    #expect(notice.text == "atlas's disk is 81% full: 206 of 254 GB.")
  }

  @Test func anOlderVisorSendsNoNotices() throws {
    let json = #"{"connected":true,"range":"1h","systems":[]}"#
    let overview = try JSONDecoder().decode(ServersOverview.self, from: Data(json.utf8))

    #expect(overview.notices == nil)
  }
}
