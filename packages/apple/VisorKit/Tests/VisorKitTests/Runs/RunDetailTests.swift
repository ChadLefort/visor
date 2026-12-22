import Foundation
import Testing

@testable import VisorKit

private struct DetailCase: Decodable, Sendable {
  struct Place: Decodable, Sendable {
    let project: String?
    let place: String?
  }

  let run: Run
  let `where`: Place
  let stops: RunStops?
  let detail: String
  let status: TicketStatus
  let label: String
}

@Test(arguments: try sharedFixture("packages/shared/src/workflow/run-detail.fixtures.json", as: [DetailCase].self))
private func aRunSaysWhereItStandsAsTheWebDoes(_ item: DetailCase) {
  #expect(item.run.detail(project: item.where.project, place: item.where.place, stops: item.stops) == item.detail)
  #expect(item.run.status == item.status)
  #expect(item.run.statusLabel == item.label)
}

private func run(_ fields: String) throws -> Run {
  try JSONDecoder().decode(Run.self, from: Data(#"{"key":"r","title":"Run",\#(fields)}"#.utf8))
}

@Test func theRunsHeadingCountsTheOnesThatWait() throws {
  let working = try run(#""state":"working""#)
  let waiting = try run(#""state":"waiting""#)

  #expect(Run.count([working]) == "1")
  #expect(Run.count([working, waiting]) == "2 · 1 needs you")
  #expect(Run.count([waiting, waiting]) == "2 · 2 need you")
}

@Test func aRunNamesTheStageItStopsAfterUnlessAnotherInstanceDecides() throws {
  let workflows = try JSONDecoder().decode(
    RunWorkflows.self,
    from: Data(#"{"workflows":[{"id":"default","name":"Default","stops":[{"id":"qa","name":"QA"}]}]}"#.utf8))

  #expect(
    workflows.stops(of: try run(#""state":"working","stopsAfter":"qa""#)) == RunStops(workflow: "Default", after: "QA"))
  #expect(workflows.stops(of: try run(#""state":"working""#)) == nil)
  #expect(
    workflows.stops(
      of: try run(#""state":"working","stopsAfter":"qa","instance":{"url":"https://a.test","name":"A"}"#)) == nil)
}
