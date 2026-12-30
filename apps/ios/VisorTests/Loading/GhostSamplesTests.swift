import Testing
import VisorKit

@testable import Visor

@MainActor
struct GhostSamplesTests {
  @Test func everyLoadingShapeHasItsSample() {
    let samples: [String: Bool] = [
      "tickets": GhostSamples.tickets.isEmpty,
      "todos": GhostSamples.todos.isEmpty,
      "needs": GhostSamples.needs.isEmpty,
      "pulls": GhostSamples.pulls.isEmpty,
      "runs": GhostSamples.runs.isEmpty,
      "systems": GhostSamples.systems.isEmpty,
      "events": GhostSamples.events.isEmpty,
      "containers": GhostSamples.containers.isEmpty,
      "jiraIssues": GhostSamples.jiraIssues.isEmpty,
      "jiraBoard": GhostSamples.jiraBoard == nil,
    ]

    #expect(samples.filter(\.value).keys.sorted() == [])
  }
}
