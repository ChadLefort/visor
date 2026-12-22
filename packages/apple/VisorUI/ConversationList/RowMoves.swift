import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- how long a move shows before the server's order
/// The order a move shows at once, kept until the dashboard sends another order or the move fails.
@Observable final class RowMoves {
  struct Ordering: Equatable {
    let sections: [Dashboard.Section]?
    let pins: [Dashboard.Pin]?

    init(_ dashboard: Dashboard) {
      sections = dashboard.sections
      pins = dashboard.pins
    }
  }

  var dragging: String?
  private var moved: (from: Ordering, to: Ordering)?
  @ObservationIgnored private var sending: Task<Void, Never>?

  func settle(_ ordering: Ordering?) {
    if let moved, ordering != moved.from { self.moved = nil }
  }

  func shown(_ dashboard: Dashboard) -> Dashboard {
    guard let moved, moved.from == Ordering(dashboard) else { return dashboard }

    var shown = dashboard

    shown.sections = moved.to.sections
    shown.pins = moved.to.pins

    return shown
  }

  func move(_ key: String, _ placement: Order.Placement, pinned: Bool, app: AppModel) {
    guard let live = app.dashboard else { return }

    var next = shown(live)

    if pinned {
      guard let pins = next.placingPin(key, placement) else { return }

      next.pins = pins
    } else {
      guard let sections = next.movingRow(key, placement) else { return }

      next.sections = sections
    }

    withAnimation(.snappy) { moved = (Ordering(live), Ordering(next)) }

    let previous = sending

    sending = Task {
      await previous?.value

      let saved: Void? = await app.attempt("Couldn't move it") { client in
        if pinned { try await client.placePin(key, placement) } else { try await client.moveRow(key, placement) }
      }

      if saved == nil { withAnimation(.snappy) { moved = nil } }
    }
  }
}

struct RowStep: Identifiable {
  let label: String
  let symbol: String
  let run: () -> Void

  var id: String { label }

  static func both(_ step: (Int) -> (() -> Void)?) -> [RowStep] {
    [("Move up", "arrow.up", -1), ("Move down", "arrow.down", 1)].compactMap { label, symbol, by in
      step(by).map { RowStep(label: label, symbol: symbol, run: $0) }
    }
  }
}

// oxlint-disable-next-line visor/comments -- the shared rule works on what the list shows
/// The rows a list lets the owner arrange, as it shows them: its pinned ones, then each section's. A row moves within
/// its own group, and a row from a section dropped into Pinned is pinned in the place it lands.
struct RowPlaces {
  let pinned: [String]
  let sections: [[String]]
  let moves: RowMoves
  let app: AppModel

  var pinning: Bool { moves.dragging.map(fromSection) ?? false }

  func steps(_ key: String) -> [RowStep] {
    RowStep.both { step(key, by: $0) }
  }

  func step(_ key: String, by step: Int) -> (() -> Void)? {
    Order.stepPlacement(groups, key, by: step).map { placement in { move(key, placement) } }
  }

  func landing(_ held: String, onto target: String) -> ReorderLanding? {
    Order.rowDrop(pinned, sections, held, onto: target).map { placement in
      ReorderLanding(edge: placement.place == .after ? .bottom : .top) { move(held, placement) }
    }
  }

  func pinLanding(_ held: String) -> ReorderLanding? {
    guard fromSection(held) else { return nil }

    return ReorderLanding(edge: .bottom) {
      if let placement = Order.rowDrop(pinned, sections, held, onto: nil) {
        move(held, placement)
      } else {
        app.perform(.pin(held, true))
      }
    }
  }

  private var groups: [[String]] { [pinned] + sections }

  private func fromSection(_ key: String) -> Bool { !pinned.contains(key) && sections.contains { $0.contains(key) } }

  private func move(_ key: String, _ placement: Order.Placement) {
    moves.move(key, placement, pinned: pinned.contains(placement.target), app: app)
  }
}

extension View {
  @ViewBuilder
  func rowReorderable(_ item: Ticket, _ places: RowPlaces?, lifts: Bool = true) -> some View {
    if let places {
      reorderable(item.key, name: item.summary, dragging: Bindable(places.moves).dragging, lifts: lifts) { held, _ in
        places.landing(held, onto: item.key)
      }
    } else {
      self
    }
  }

  @ViewBuilder
  func pinLanding(_ places: RowPlaces?) -> some View {
    if let places {
      reorderable("pinned", name: "Pinned", dragging: Bindable(places.moves).dragging, lifts: false) { held, _ in
        places.pinLanding(held)
      }
    } else {
      self
    }
  }
}
