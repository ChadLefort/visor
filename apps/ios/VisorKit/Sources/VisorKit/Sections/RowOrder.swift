import Foundation

extension Dashboard {
  // oxlint-disable-next-line visor/comments -- what the shown order is until the server sends the saved one
  /// The sections with a chat or ticket moved within its own, as the server saves the move: the shared `moveRow`.
  public func movingRow(_ key: String, _ placement: Order.Placement) -> [Section]? {
    let sections = sections ?? []

    return Order.moveWithin(sections.map(\.keys), key, placement).map { moved in
      zip(sections, moved).map { Section(id: $0.id, keys: $1) }
    }
  }

  // oxlint-disable-next-line visor/comments -- what the shown order is until the server sends the saved one
  /// The pins with a chat or ticket pinned beside another pinned one, or moved there if it's pinned already: the shared
  /// `placePin`.
  public func placingPin(_ key: String, _ placement: Order.Placement) -> [Pin]? {
    (pins ?? []).placing(.item(key), beside: .item(placement.target), placement.place)
  }
}

extension [Dashboard.Pin] {
  func placing(_ pin: Dashboard.Pin, beside target: Dashboard.Pin, _ place: Order.Place) -> [Dashboard.Pin]? {
    let pinned = contains(pin) ? self : self + [pin]
    let ids = pinned.map(\.id)

    return Order.moveWithin([ids], pin.id, Order.Placement(target: target.id, place: place))?.first?.compactMap { id in
      pinned.first { $0.id == id }
    }
  }
}

extension Dashboard.Pin {
  fileprivate var id: String { kind == "item" ? "item:\(key ?? "")" : "project:\(path ?? "")" }
}

extension VisorClient {
  public func moveRow(_ key: String, _ placement: Order.Placement) async throws {
    nonisolated struct Move: Encodable {
      let key: String
      let target: String
      let place: Order.Place
    }

    try await send("/api/sections/move", Move(key: key, target: placement.target, place: placement.place))
  }

  public func placePin(_ key: String, _ placement: Order.Placement) async throws {
    nonisolated struct Place: Encodable {
      let pin: Dashboard.Pin
      let target: Dashboard.Pin
      let place: Order.Place
    }

    try await send(
      "/api/pins/place", Place(pin: .item(key), target: .item(placement.target), place: placement.place))
  }
}
