import Testing

@testable import VisorKit

private struct OrderFixture: Decodable {
  struct MoveCase: Decodable {
    let name: String
    let order: [String]
    let pinned: [String]
    let move: ProjectOrder.Move
    let result: [String]?
  }

  struct DropCase: Decodable {
    let name: String
    let order: [String]
    let path: String
    let target: String
    let place: ProjectOrder.Move.Place
  }

  struct StepCase: Decodable {
    let name: String
    let order: [String]
    let pinned: [String]
    let path: String
    let step: Int
    let move: ProjectOrder.Move?
  }

  let moves: [MoveCase]
  let drops: [DropCase]
  let steps: [StepCase]
}

@Test func projectOrderMatchesSharedFixtures() throws {
  let fixture: OrderFixture = try sharedFixture("packages/shared/src/projects/project-order.fixtures.json")

  try #require(!fixture.moves.isEmpty && !fixture.drops.isEmpty && !fixture.steps.isEmpty)

  for item in fixture.moves {
    #expect(ProjectOrder.move(item.order, pinned: item.pinned, item.move) == item.result, "\(item.name)")
  }

  for item in fixture.drops {
    #expect(ProjectOrder.drop(item.order, path: item.path, onto: item.target).place == item.place, "\(item.name)")
  }

  for item in fixture.steps {
    #expect(
      ProjectOrder.step(item.order, pinned: item.pinned, path: item.path, by: item.step) == item.move, "\(item.name)")
  }
}
