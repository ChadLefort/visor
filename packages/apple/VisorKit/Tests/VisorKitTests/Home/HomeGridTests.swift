import Testing

@testable import VisorKit

struct HomeGridTests {
  private func card(
    _ id: String, _ kind: HomeCard.Kind, _ box: (Int, Int, Int, Int)? = nil
  ) throws
    -> HomeCard
  {
    var object: [String: JSONValue] = ["id": .string(id), "kind": .string(kind.rawValue)]

    if let box {
      object["x"] = .number(Double(box.0))
      object["y"] = .number(Double(box.1))
      object["w"] = .number(Double(box.2))
      object["h"] = .number(Double(box.3))
    }

    return try #require(HomeCard(.object(object)))
  }

  private func usual() throws -> [HomeCard] {
    HomeGrid.phoneOrder([try card("needs", .needs), try card("today", .today), try card("todos", .todos)])
  }

  private func boxes(_ cards: [HomeCard]) -> [String] {
    cards.map { card in card.box.map { "\(card.id) \($0.x),\($0.y) \($0.w)x\($0.h)" } ?? "\(card.id) unplaced" }
  }

  @Test func addingTakesTheFirstFreeSpotWithAFreshID() throws {
    let added = try #require(HomeGrid.add([try card("server", .server, (0, 0, 5, 4))], kind: .server, system: "pbody"))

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
    #expect(HomeCard.cards(nil).map(\.id) == HomeCard.defaults.map(\.id))
  }

  @Test func aCardWithNothingToShowTakesOneRowAndTheRowsItLeavesCloseUp() throws {
    let side = [try card("needs", .needs, (0, 0, 6, 6)), try card("today", .today, (6, 0, 6, 6))]
    let below = try card("todos", .todos, (0, 6, 12, 4))

    #expect(
      boxes(HomeGrid.folded(side + [below], quiet: ["needs"])) == ["needs 0,0 6x1", "today 6,0 6x6", "todos 0,6 12x4"])
    #expect(
      boxes(HomeGrid.folded(side + [below], quiet: ["needs", "today"])) == [
        "needs 0,0 6x1", "today 6,0 6x1", "todos 0,1 12x4",
      ])
  }

  @Test func aWeatherCardAtAPresetTakesTheNewShowsSize() throws {
    let cards = [try card("weather", .weather, (0, 0, 4, 3)), try card("todos", .todos, (0, 3, 5, 6))]
    let shown = HomeGrid.show(cards, id: "weather", .hourly)

    #expect(boxes(shown) == ["weather 0,0 10x4", "todos 0,4 5x6"])
  }

  @Test func cardsAddedOneAfterAnotherEachGetTheirOwnSpot() throws {
    var cards = try usual()

    for kind: HomeCard.Kind in [.weather, .weather, .weather, .clock, .working, .server, .containers] {
      cards = try #require(HomeGrid.add(cards, kind: kind))
    }

    cards = HomeGrid.show(HomeGrid.show(cards, id: "weather-2", .hourly), id: "weather-3", .daily)

    let placed = cards.compactMap(\.box)

    #expect(
      Set(cards.map(\.id)) == [
        "needs", "today", "todos", "weather", "weather-2", "weather-3", "clock", "working", "server", "containers",
      ])
    #expect(cards.first { $0.id == "weather-3" }?.shows == .daily)
    #expect(placed.count == cards.count)
    #expect(
      placed.indices.allSatisfy { one in placed.indices.allSatisfy { one == $0 || !placed[one].overlaps(placed[$0]) } })
  }

  @Test func aFullHomeTakesNoMoreCards() throws {
    var cards: [HomeCard] = []

    for _ in 0..<HomeGrid.most { cards = try #require(HomeGrid.add(cards, kind: .clock)) }

    #expect(HomeGrid.add(cards, kind: .clock) == nil)
  }

  @Test func aCardTurnedOffComesBackWhereItWas() throws {
    let cards = try usual()
    let today = try #require(cards.first { $0.id == "today" })
    let off = HomeGrid.remove(cards, id: "today")

    #expect(off.map(\.id) == cards.map(\.id).filter { $0 != "today" })
    #expect(try #require(HomeGrid.restore(off, today)).first { $0.id == "today" }?.box == today.box)
    #expect(HomeGrid.restore(cards, today) == nil)
  }

  @Test func weatherWaitsOnHomeAssistantAndServerCardsOnBeszel() {
    #expect(HomeCard.Kind.weather.needs(homeAssistant: false, servers: true) == "Home Assistant")
    #expect(HomeCard.Kind.weather.needs(homeAssistant: true, servers: false) == nil)
    #expect(HomeCard.Kind.server.needs(homeAssistant: true, servers: false) == "Beszel")
    #expect(HomeCard.Kind.containers.needs(homeAssistant: true, servers: false) == "Beszel")
    #expect(HomeCard.Kind.server.needs(homeAssistant: false, servers: nil) == nil)
    #expect(HomeCard.Kind.clock.needs(homeAssistant: false, servers: false) == nil)
  }

  @Test func anotherServerCardShowsASystemNoCardShowsYet() throws {
    let systems = ["atlas", "pbody", "cake"]
    let first = try #require(HomeGrid.add([], kind: .server))

    #expect(HomeGrid.nextSystem([], .server, systems: systems) == nil)
    #expect(HomeGrid.nextSystem(first, .server, systems: systems) == "pbody")
    #expect(HomeGrid.nextSystem(first, .containers, systems: systems) == nil)

    let second = try #require(HomeGrid.add(first, kind: .server, system: "pbody"))

    #expect(HomeGrid.nextSystem(second, .server, systems: systems) == "cake")
    #expect(HomeGrid.nextSystem(second, .server, systems: ["atlas", "pbody"]) == nil)
  }
}
