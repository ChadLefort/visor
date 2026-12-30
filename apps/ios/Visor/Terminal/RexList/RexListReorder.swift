import Observation
import SwiftUI
import VisorKit

@Observable
final class RexReorder {
  var dragging: String?
  private var moved: [String: [String]] = [:]
  @ObservationIgnored private var sending: [String: Task<Void, Never>] = [:]

  func sorted<Item: Identifiable>(_ items: [Item], in list: String) -> [Item] where Item.ID == String {
    moved[list].map { RexOrder.sorted(items, by: $0, id: \.id) } ?? items
  }

  // oxlint-disable-next-line visor/comments -- Rex places each move relative to the order before it
  // Shown at once, until the Rex action and the list read after it end; a refused move reads Rex's own order back.
  // Rex places each move relative to the order before it, so a list's moves reach Rex one at a time.
  func move(_ id: String, to order: [String], in list: String, send: @escaping (String?) -> Task<Void, Never>) {
    moved[list] = order

    let before = RexOrder.before(id, in: order)
    let previous = sending[list]

    sending[list] = Task {
      await previous?.value
      await send(before).value

      if moved[list] == order { moved[list] = nil }
    }
  }
}

extension AppModel {
  func moveRexSession(_ id: String, to order: [String], in list: String, on destination: RexDestination) {
    terminals.rexReorder.move(id, to: order, in: list) { before in
      self.rexAct("Couldn't move the session", session: id, .moveSession(before: before), on: destination)
    }
  }

  func moveRexTab(_ id: String, to order: [String], in session: String, on destination: RexDestination) {
    terminals.rexReorder.move(id, to: order, in: session) { before in
      self.rexAct("Couldn't move the tab", session: session, .moveWindow(id, before: before), on: destination)
    }
  }
}

struct RexReorderPlace {
  let id: String
  let name: String
  let order: [String]
  let move: (String, [String]) -> Void

  static func session(
    _ session: RexSessions.Session, among sessions: [RexSessions.Session], in list: String, app: AppModel,
    on destination: RexDestination
  ) -> RexReorderPlace {
    RexReorderPlace(id: session.id, name: session.name, order: sessions.map(\.id)) {
      app.moveRexSession($0, to: $1, in: list, on: destination)
    }
  }

  static func tab(
    _ window: RexSessions.Window, number: Int, in session: RexSessions.Session, among windows: [RexSessions.Window],
    app: AppModel, on destination: RexDestination
  ) -> RexReorderPlace {
    RexReorderPlace(id: window.id, name: window.name(number), order: windows.map(\.id)) {
      app.moveRexTab($0, to: $1, in: session.id, on: destination)
    }
  }
}

struct RexReorderItems: View {
  let place: RexReorderPlace

  var body: some View {
    ForEach([("Move up", "arrow.up", -1), ("Move down", "arrow.down", 1)], id: \.2) { label, symbol, by in
      if let order = RexOrder.step(place.order, place.id, by: by, among: place.order) {
        Button(label, systemImage: symbol) { place.move(place.id, order) }
      }
    }
  }
}

extension View {
  func rexReorderable(_ place: RexReorderPlace, lifts: Bool = true) -> some View {
    modifier(RexReorderable(place: place, lifts: lifts))
  }
}

private struct RexReorderable: ViewModifier {
  @Environment(AppModel.self) private var app
  let place: RexReorderPlace
  let lifts: Bool

  func body(content: Content) -> some View {
    content.reorderable(place.id, name: place.name, dragging: Bindable(app.terminals.rexReorder).dragging, lifts: lifts)
    {
      held, below in
      RexOrder.place(place.order, held, beside: place.id, after: below).map { order in
        ReorderLanding(edge: below ? .bottom : .top) { place.move(held, order) }
      }
    }
  }
}
