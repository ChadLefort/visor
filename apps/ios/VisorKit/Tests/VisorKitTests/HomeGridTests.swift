import Testing

@testable import VisorKit

struct HomeGridTests {
  private func card(
    _ id: String, _ kind: HomeCard.Kind, _ box: (Int, Int, Int, Int)? = nil, width: Int? = nil
  )
    -> HomeCard
  {
    var object: [String: JSONValue] = ["id": .string(id), "kind": .string(kind.rawValue)]

    if let box {
      object["x"] = .number(Double(box.0))
      object["y"] = .number(Double(box.1))
      object["w"] = .number(Double(box.2))
      object["h"] = .number(Double(box.3))
    }

    if let width { object["width"] = .number(Double(width)) }

    return HomeCard(.object(object))!
  }

  private func boxes(_ cards: [HomeCard]) -> [String] {
    cards.map { "\($0.id) \($0.box!.x),\($0.box!.y) \($0.box!.w)x\($0.box!.h)" }
  }

  @Test func listSavedBeforeTheGridFlowsAsHomeShowedIt() {
    let placed = HomeGrid.place([
      card("clock", .clock, width: 3), card("needs", .needs), card("today", .today, width: 2),
      card("weather", .weather), card("todos", .todos, width: 2),
    ])

    #expect(
      boxes(placed) == [
        "clock 0,0 12x3", "needs 0,3 4x6", "today 4,3 8x6", "weather 0,9 4x3", "todos 4,9 8x6",
      ])
  }

  @Test func aPhoneStacksInReadingOrder() {
    let cards = [
      card("todos", .todos, (4, 0, 6, 9)), card("clock", .clock, (0, 0, 4, 2)), card("weather", .weather, (0, 2, 4, 6)),
    ]

    #expect(HomeGrid.phoneOrder(cards).map(\.id) == ["clock", "todos", "weather"])
  }

  @Test func movingACardUpRepacksFromThere() {
    let layout = [
      card("clock", .clock, (0, 0, 4, 3)), card("weather", .weather, (4, 0, 4, 3)),
      card("needs", .needs, (0, 3, 5, 6)), card("today", .today, (7, 3, 5, 6)), card("todos", .todos, (0, 9, 12, 4)),
    ]

    let moved = HomeGrid.move(layout, id: "today", to: 1)

    #expect(moved.map(\.id) == ["clock", "today", "weather", "needs", "todos"])
    #expect(boxes(moved).prefix(4) == ["clock 0,0 4x3", "today 4,0 5x6", "weather 0,3 4x3", "needs 0,6 5x6"])
  }

  @Test func addingTakesTheFirstFreeSpotWithAFreshID() throws {
    let added = try #require(HomeGrid.add([card("server", .server, (0, 0, 5, 4))], kind: .server, system: "pbody"))

    #expect(added.map(\.id) == ["server", "server-2"])
    #expect(added[1].system == "pbody")
    #expect(boxes(added)[1] == "server-2 5,0 5x4")
  }

  @Test func unknownFieldsAndBadCardsAreHandled() {
    let saved: [JSONValue] = [
      .object(["id": .string("a"), "kind": .string("clock"), "future": .bool(true)]),
      .object(["id": .string("a"), "kind": .string("clock")]),
      .object(["id": .string("b"), "kind": .string("unknown")]),
      .object(["id": .string("bad id!"), "kind": .string("clock")]),
    ]

    let cards = HomeCard.cards(saved)

    #expect(cards.map(\.id) == ["a"])
    #expect(cards[0].fields["future"] == .bool(true))
    #expect(HomeCard.cards(nil).map(\.id) == ["needs", "today", "todos"])
  }

  @Test func aWeatherCardAtAPresetTakesTheNewShowsSize() {
    let cards = [card("weather", .weather, (0, 0, 4, 3)), card("todos", .todos, (0, 3, 5, 6))]
    let shown = HomeGrid.show(cards, id: "weather", .hourly)

    #expect(boxes(shown) == ["weather 0,0 10x4", "todos 0,4 5x6"])
  }
}
