import Foundation
import Testing

@testable import VisorKit

private func dashboard(sections: [[String: Any]] = [], pins: [[String: String]] = []) throws -> Dashboard {
  var json = try #require(JSONSerialization.jsonObject(with: fixture("dashboard.json")) as? [String: Any])

  json["sections"] = sections
  json["pins"] = pins

  return try JSONDecoder().decode(Dashboard.self, from: JSONSerialization.data(withJSONObject: json))
}

private func sentBody() throws -> [String: JSONValue] {
  try JSONDecoder().decode([String: JSONValue].self, from: try #require(StubProtocol.seenBody))
}

@Test func aRowMovesOnlyWithinItsOwnSection() throws {
  let board = try dashboard(sections: [
    ["id": "chats", "keys": ["a", "b", "c"]], ["id": "project:/work/visor", "keys": ["TEST-1", "TEST-2"]],
  ])

  #expect(
    board.movingRow("c", Order.Placement(target: "a", place: .before))
      == [
        Dashboard.Section(id: "chats", keys: ["c", "a", "b"]),
        Dashboard.Section(id: "project:/work/visor", keys: ["TEST-1", "TEST-2"]),
      ])
  #expect(board.movingRow("a", Order.Placement(target: "TEST-1", place: .after)) == nil)
}

private struct PinsFixture: Decodable {
  struct Placing: Decodable {
    let pin: Dashboard.Pin
    let target: Dashboard.Pin
    let place: Order.Place
  }

  struct PlaceCase: Decodable {
    let name: String
    let pins: [Dashboard.Pin]
    let place: Placing
    let result: [Dashboard.Pin]?
  }

  let places: [PlaceCase]
}

@Test func pinPlacesMatchSharedFixtures() throws {
  let fixture: PinsFixture = try sharedFixture("packages/shared/src/home/pin-places.fixtures.json")

  try #require(!fixture.places.isEmpty)

  for item in fixture.places {
    let placed = item.pins.placing(item.place.pin, beside: item.place.target, item.place.place)

    #expect(placed == item.result, "\(item.name)")
  }
}

extension StubbedNetworkTests {
  @Test func rowMovesSendTheItemKeysAndWherePinsLandSendItemPins() async throws {
    StubProtocol.handler = nil
    StubProtocol.answer = (200, [:], #"{"ok":true}"#)

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())

    try await client.moveRow("TEST-2", Order.Placement(target: "TEST-1", place: .before))
    #expect(StubProtocol.seen?.url?.path == "/api/sections/move")
    #expect(try sentBody() == ["key": .string("TEST-2"), "target": .string("TEST-1"), "place": .string("before")])

    StubProtocol.answer = (200, [:], "[]")
    try await client.placePin("chat-c", Order.Placement(target: "TEST-1", place: .after))
    #expect(StubProtocol.seen?.url?.path == "/api/pins/place")
    #expect(
      try sentBody() == [
        "pin": .object(["kind": .string("item"), "key": .string("chat-c")]),
        "target": .object(["kind": .string("item"), "key": .string("TEST-1")]),
        "place": .string("after"),
      ])

    try await client.placePin(
      Dashboard.Pin.id(ofProject: "/work/visor"), Order.Placement(target: "chat-c", place: .before))
    #expect(
      try sentBody() == [
        "pin": .object(["kind": .string("project"), "path": .string("/work/visor")]),
        "target": .object(["kind": .string("item"), "key": .string("chat-c")]),
        "place": .string("before"),
      ])

    try await client.pin(Dashboard.Pin.id(ofProject: "/work/visor"), true)
    #expect(StubProtocol.seen?.url?.path == "/api/pins")
    #expect(
      try sentBody() == [
        "pin": .object(["kind": .string("project"), "path": .string("/work/visor")]), "pinned": .bool(true),
      ])
  }
}
