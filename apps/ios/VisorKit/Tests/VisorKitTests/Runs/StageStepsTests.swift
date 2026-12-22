import Foundation
import Testing

@testable import VisorKit

private struct StageStepsCase: Decodable {
  struct Step: Decodable, Equatable {
    let id: String
    let state: String
    let current: Bool
  }

  let name: String
  let ticket: JSONValue
  let steps: [Step]
}

@Test func readsEachStageAsTheWebsLifecycleStepsDo() throws {
  let cases = try sharedFixture("packages/shared/src/chats/lifecycle-steps.fixtures.json", as: [StageStepsCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let changes = try #require(
      try JSONSerialization.jsonObject(with: JSONEncoder().encode(item.ticket)) as? [String: Any])
    let steps = try demoTicket(changes).stageSteps.map { step in
      switch step.state {
      case .current(let status): StageStepsCase.Step(id: step.id, state: status.rawValue, current: true)
      case .completed: StageStepsCase.Step(id: step.id, state: "completed", current: false)
      case .skipped: StageStepsCase.Step(id: step.id, state: "skipped", current: false)
      case .pending: StageStepsCase.Step(id: step.id, state: "pending", current: false)
      }
    }

    #expect(steps == item.steps, "\(item.name)")
  }
}
