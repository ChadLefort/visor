import Observation
import SwiftUI
import VisorKit

struct PageHistory {
  let canGoBack: Bool
  let canGoForward: Bool
  let back: () -> Void
  let forward: () -> Void
}

extension View {
  func pageBack(enabled: Bool = true, _ back: @escaping () -> Void) -> some View {
    paneValue(
      \.pageHistory,
      enabled ? PageHistory(canGoBack: true, canGoForward: false, back: back, forward: {}) : nil)
  }
}

@Observable
final class History {
  struct Spot: Hashable {
    let place: Place
    let path: [Route]
  }

  private(set) var back: [Spot] = []
  private(set) var forward: [Spot] = []
  @ObservationIgnored private(set) var current: Spot?

  func saw(_ spot: Spot) {
    guard spot != current else { return }

    if let current { back.append(current) }

    forward.removeAll()
    current = spot
  }

  func goBack(_ app: AppModel) {
    guard let spot = back.popLast() else { return }

    if let current { forward.append(current) }

    go(to: spot, app)
  }

  func goForward(_ app: AppModel) {
    guard let spot = forward.popLast() else { return }

    if let current { back.append(current) }

    go(to: spot, app)
  }

  func forget() {
    back.removeAll()
    forward.removeAll()
    current = nil
  }

  private func go(to spot: Spot, _ app: AppModel) {
    current = spot
    app.tab = spot.place
    app.paths[spot.place] = spot.path
  }
}
