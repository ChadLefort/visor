import Testing

@testable import VisorKit

private struct ProjectOrderFixture: Decodable {
  struct MoveCase: Decodable {
    let name: String
    let order: [String]
    let pinned: [String]
    let move: ProjectOrder.Move
    let result: [String]?
  }

  let moves: [MoveCase]
}

@Test func projectMovesMatchSharedFixtures() throws {
  let fixture: ProjectOrderFixture = try sharedFixture("packages/shared/src/projects/project-order.fixtures.json")

  try #require(!fixture.moves.isEmpty)

  for item in fixture.moves {
    let groups = ProjectOrder.pinGroups(item.order, pinned: item.pinned)

    #expect(ProjectOrder.move(groups, item.move) == item.result, "\(item.name)")
  }
}
