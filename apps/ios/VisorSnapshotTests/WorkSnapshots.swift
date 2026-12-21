import Foundation
import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func assignedTickets() async throws {
    let app = try await FixtureVisor.app()
    let decoder = JSONDecoder()
    let captured = try decoder.decode(
      [Dashboard.JiraState.Candidate].self, from: try FixtureVisor.fixture("jira-assigned.json"))
    let another = try decoder.decode(
      Dashboard.JiraState.Candidate.self,
      from: Data(#"{"key":"TEST-426","summary":"Cake countdown on the rewards page is off by one"}"#.utf8))
    let candidates = captured + [another]
    let assigned = app.queries[JiraService.assigned]

    app.queries.set(JiraService.assigned, candidates)

    try assertLook(
      NavigationStack {
        CardList { AssignedTickets(candidates: candidates, assigned: assigned, empty: nil, folds: Folds()) }.pageTitle(
          "Work")
      }
      .environment(app),
      named: "assigned")
  }
}
