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

  func recordsHistory(_ model: PaneModel, while recording: Bool) -> some View {
    modifier(HistoryRecorder(model: model, recording: recording))
  }
}

extension Navigation {
  func spot(among tabs: [Place]) -> History.Spot {
    let place = shown(among: tabs)

    return History.Spot(place: place, path: paths[place] ?? [])
  }
}

@Observable
final class History {
  struct Spot: Hashable {
    let place: Place
    let path: [Route]
  }

  struct Move {
    let from: HistorySnapshotKey.Kind
    let to: HistorySnapshotKey.Kind
    let take: () -> Void
  }

  private let navigation: Navigation
  private(set) var back: [Spot] = []
  private(set) var forward: [Spot] = []
  @ObservationIgnored private(set) var current: Spot?
  @ObservationIgnored private var pageDepth = 0

  init(_ navigation: Navigation) { self.navigation = navigation }

  func saw(_ spot: Spot) {
    guard spot != current else { return }

    if let current { back.append(current) }

    forward.removeAll()
    current = spot
    pageDepth = 0
  }

  func move(_ direction: HistoryDirection, page: PageHistory?, among tabs: [Place]) -> Move? {
    let spot = current ?? navigation.spot(among: tabs)

    if let page, let move = pageMove(direction, page: page, at: spot) { return move }

    switch direction {
    case .back:
      guard let target = back.last else { return nil }

      return Move(from: .spot(spot), to: .spot(target)) { [self] in
        guard let target = back.popLast() else { return }

        if let current { forward.append(current) }

        go(to: target)
      }
    case .forward:
      guard let target = forward.last else { return nil }

      return Move(from: .spot(spot), to: .spot(target)) { [self] in
        guard let target = forward.popLast() else { return }

        if let current { back.append(current) }

        go(to: target)
      }
    }
  }

  func forget() {
    back.removeAll()
    forward.removeAll()
    current = nil
    pageDepth = 0
  }

  private func pageMove(_ direction: HistoryDirection, page: PageHistory, at spot: Spot) -> Move? {
    switch direction {
    case .back where page.canGoBack:
      let from = max(pageDepth, 1)

      return Move(from: .pageSub(spot, from), to: from == 1 ? .spot(spot) : .pageSub(spot, from - 1)) { [self] in
        pageDepth = from - 1
        page.back()
      }
    case .forward where page.canGoForward:
      let from = pageDepth

      return Move(from: from == 0 ? .spot(spot) : .pageSub(spot, from), to: .pageSub(spot, from + 1)) { [self] in
        pageDepth = from + 1
        page.forward()
      }
    default:
      return nil
    }
  }

  private func go(to spot: Spot) {
    current = spot
    pageDepth = 0
    navigation.tab = spot.place
    navigation.paths[spot.place] = spot.path
  }
}

private struct HistoryRecorder: ViewModifier {
  let model: PaneModel
  let recording: Bool
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.onChange(of: model.navigation.spot(among: app.tabs), initial: true) { _, spot in
      if recording { model.history.saw(spot) }
    }
  }
}
