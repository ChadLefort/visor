import Testing

@testable import VisorKit

private struct OrderFixture: Decodable {
  struct MoveCase: Decodable {
    let name: String
    let groups: [[String]]
    let item: String
    let target: String
    let place: Order.Place
    let result: [[String]]?
  }

  struct DropCase: Decodable {
    let name: String
    let groups: [[String]]
    let item: String
    let target: String
    let placement: Order.Placement?
  }

  struct StepCase: Decodable {
    let name: String
    let groups: [[String]]
    let item: String
    let step: Int
    let placement: Order.Placement?
  }

  struct RowDropCase: Decodable {
    let name: String
    let pinned: [String]
    let sections: [[String]]
    let item: String
    let target: String?
    let placement: Order.Placement?
  }

  let moves: [MoveCase]
  let drops: [DropCase]
  let steps: [StepCase]
  let rowDrops: [RowDropCase]
}

@Test func orderMatchesSharedFixtures() throws {
  let fixture: OrderFixture = try sharedFixture("packages/shared/src/order/order.fixtures.json")

  try #require(
    !fixture.moves.isEmpty && !fixture.drops.isEmpty && !fixture.steps.isEmpty && !fixture.rowDrops.isEmpty)

  for item in fixture.moves {
    let placement = Order.Placement(target: item.target, place: item.place)

    #expect(Order.moveWithin(item.groups, item.item, placement) == item.result, "\(item.name)")
  }

  for item in fixture.drops {
    #expect(Order.dropPlacement(item.groups, item.item, onto: item.target) == item.placement, "\(item.name)")
  }

  for item in fixture.steps {
    #expect(Order.stepPlacement(item.groups, item.item, by: item.step) == item.placement, "\(item.name)")
  }

  for item in fixture.rowDrops {
    let placement = Order.rowDrop(item.pinned, item.sections, item.item, onto: item.target)

    #expect(placement == item.placement, "\(item.name)")
  }
}
