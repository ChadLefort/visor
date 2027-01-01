import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
struct JiraBoardSearchTests {
  @Test func aFailedSearchSaysSoRatherThanThatNothingMatches() async throws {
    let client = try StubVisor.client("https://board-search.local:3141") { request in
      guard request.url?.path() == "/api/jira/boards/search" else {
        return (
          200, #"{"boards":[{"id":1,"name":"Portal","type":"scrum"}],"complete":false,"readAt":"2026-03-02T09:00:00Z"}"#
        )
      }

      return request.url?.query()?.contains("turret") == true ? (200, "[]") : (502, #"{"error":"Jira didn't answer"}"#)
    }
    let app = AppModel(showing: client)
    let boards = JiraBoardSearch()

    await boards.load(app)
    boards.query = "turret"
    await boards.search(app)
    #expect(boards.found.value?.isEmpty == true)

    boards.query = "cube"
    await boards.search(app)
    #expect(boards.found.value == nil)
    #expect(boards.found.problem != nil)
  }
}
