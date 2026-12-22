import Foundation
import Testing

@testable import VisorKit

private struct FrameEditorFixtures: Decodable {
  struct Box: Decodable, Equatable {
    let x: Int
    let y: Int
    let w: Int
    let h: Int
  }

  struct Spot: Decodable, Equatable {
    let x: Int
    let y: Int
  }

  struct Added: Decodable, Equatable {
    let id: String
    let x: Int
    let y: Int
    let w: Int
    let h: Int
  }

  struct DragCase: Decodable {
    let name: String
    let cards: [FrameCard]
    let cardId: String
    let dx: Double
    let dy: Double
    let mode: String
    let idle: Bool
    let center: Bool
    let expected: Box
  }

  struct DropCase: Decodable {
    let name: String
    let cards: [FrameCard]
    let card: FrameCard
    let drawn: Spot
    let idle: Bool
    let center: Bool
    let expected: Spot?
  }

  struct AddCase: Decodable {
    let name: String
    let cards: [FrameCard]
    let kind: String
    let entity: String?
    let idle: Bool
    let expected: Added?
  }

  struct VariantCase: Decodable {
    let card: FrameCard
    let look: String
    let variant: String?
  }

  struct IconCase: Decodable {
    let query: String
    let expected: [String]
  }

  let dragCard: [DragCase]
  let dropCard: [DropCase]
  let addCard: [AddCase]
  let cardVariant: [VariantCase]
  let iconSearch: [IconCase]
}

@Suite("Frame editor parity")
struct FrameEditorTests {
  @Test("Shared frame-editor fixtures match Swift implementation")
  func sharedFixtures() throws {
    let fixtures = try sharedFixture(
      "packages/frame-shared/src/layout/editor.fixtures.json", as: FrameEditorFixtures.self)

    for item in fixtures.dragCard {
      let card = try #require(item.cards.first { $0.id == item.cardId })
      let mode = try #require(FrameGridEditMode(rawValue: item.mode))
      let moved = FrameEditor.dragCard(
        item.cards, card: card, dx: item.dx, dy: item.dy, mode: mode, idle: item.idle, center: item.center)

      #expect(
        FrameEditorFixtures.Box(x: moved.x, y: moved.y, w: moved.w, h: moved.h) == item.expected,
        "\(item.name)")
    }

    for item in fixtures.dropCard {
      let placed = FrameEditor.dropCard(
        item.cards, card: item.card, drawnX: item.drawn.x, drawnY: item.drawn.y,
        idle: item.idle, center: item.center)

      #expect(
        placed.map { FrameEditorFixtures.Spot(x: $0.x, y: $0.y) } == item.expected,
        "\(item.name)")
    }

    for item in fixtures.addCard {
      let added = FrameEditor.addCard(item.cards, kind: item.kind, entity: item.entity, idle: item.idle)

      #expect(
        added.map { FrameEditorFixtures.Added(id: $0.id, x: $0.x, y: $0.y, w: $0.w, h: $0.h) } == item.expected,
        "\(item.name)")
    }

    for item in fixtures.cardVariant {
      #expect(FrameCardMetrics.cardLook(item.card).rawValue == item.look)
      #expect(FrameCardMetrics.cardVariant(item.card) == item.variant)
    }

    for item in fixtures.iconSearch {
      #expect(FrameEditor.findIcons(item.query).map(\.name) == item.expected, "\(item.query)")
    }

    #expect(FrameEditor.findIcons("").count == FrameRules.server.icons.count)
    #expect(FrameEditor.iconLabel("sofa") == "Living room, sofa, couch")
  }

  @Test("FrameLive applies SSE events and ignores malformed payloads")
  func liveStreamApply() {
    var live = FrameLive()

    let todayEvent = ServerSentEvent(
      event: "today",
      data: #"{"events":[],"todos":[],"needs":[],"needsCount":0,"working":[]}"#)
    let appliedToday = live.apply(todayEvent)
    #expect(appliedToday)
    #expect(live.today?.needsCount == 0)

    let serversEvent = ServerSentEvent(
      event: FrameRules.server.stream.serversEvent,
      data: #"{"connected":true,"systems":[{"id":"s1","name":"GLaDOS","status":"up","cpu":24}],"containers":[]}"#)
    let appliedServers = live.apply(serversEvent)
    #expect(appliedServers)
    #expect(live.servers?.systems.first?.name == "GLaDOS")

    let broken = ServerSentEvent(event: "weather", data: "not json")
    let appliedBroken = live.apply(broken)
    #expect(!appliedBroken)
    #expect(live.weather == nil)
  }

  @Test("Pack cards, center offset, and light steps follow shared rules")
  func layoutAndLightRules() {
    let cards = [
      FrameCard(id: "a", kind: "entity", entity: "light.a", x: 6, y: 1, w: 5, h: 2),
      FrameCard(id: "b", kind: "entity", entity: "light.b", x: 6, y: 3, w: 5, h: 2),
      FrameCard(id: "c", kind: "entity", entity: "sensor.c", x: 6, y: 5, w: 5, h: 2),
      FrameCard(id: "d", kind: "entity", entity: "sensor.d", x: 6, y: 7, w: 5, h: 2),
    ]
    let packed = FrameEditor.packCards(cards)

    #expect(packed.count == 1)
    #expect(packed[0].map { [$0.x, $0.y] } == [[0, 1], [5, 1], [10, 1], [0, 3]])
    #expect(FrameEditor.validLightSteps([10, 30, 50, 75, 100]))
    #expect(!FrameEditor.validLightSteps([10, 30, 30, 75, 100]))
    #expect(!FrameEditor.validLightSteps([0, 30, 50, 75, 100]))
  }
}
