import Observation
import SwiftUI
import VisorKit

struct PageHistory {
  let canGoBack: Bool
  let canGoForward: Bool
  let back: () -> Void
  let forward: () -> Void
  // oxlint-disable-next-line visor/comments -- Chromium draws its page in another process
  /// The view a web page is drawn in. Such a page shows its own steps, and AppKit can't take its picture.
  var web: NSView?
  // oxlint-disable-next-line visor/comments -- WebKit doesn't say when a page left a scroll alone, as Chromium does
  /// Asks a page that can't tell by itself whether it scrolls sideways at a point in `web`.
  var scrolls: ((HistoryDirection, NSPoint) async -> Bool)?

  func steps(_ direction: HistoryDirection) -> Bool { direction == .back ? canGoBack : canGoForward }

  /// Whether the web page takes the step itself, which it then also shows itself.
  func stepsWeb(_ direction: HistoryDirection) -> Bool { web != nil && steps(direction) }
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
    struct Pictures {
      let from: HistorySnapshotKey.Kind
      let to: HistorySnapshotKey.Kind
    }

    let pictures: Pictures?
    let take: () -> Void
  }

  private let navigation: Navigation
  private var stack = HistoryStack<Spot>()

  var back: [Spot] { stack.back }
  var forward: [Spot] { stack.forward }
  var current: Spot? { stack.current }

  init(_ navigation: Navigation) { self.navigation = navigation }

  func saw(_ spot: Spot) { stack.saw(spot) }

  func move(_ direction: HistoryDirection, page: PageHistory?, among tabs: [Place]) -> Move? {
    let stepDirection: HistoryStepDirection = direction == .back ? .back : .forward
    guard
      let step = stack.plan(
        stepDirection,
        fallbackSpot: navigation.spot(among: tabs),
        pageCanGoBack: page?.canGoBack ?? false,
        pageCanGoForward: page?.canGoForward ?? false)
    else { return nil }

    let withinPage = step.action == .pageBack || step.action == .pageForward
    let pictures = Move.Pictures(from: snapshotKind(step.from), to: snapshotKind(step.to))

    return Move(pictures: page?.web != nil && withinPage ? nil : pictures) { [self] in
      let destination = stack.commit(step)

      switch step.action {
      case .pageBack: page?.back()
      case .pageForward: page?.forward()
      case .spotBack, .spotForward:
        if let destination { show(destination) }
      }
    }
  }

  func show(_ spot: Spot) {
    navigation.tab = spot.place
    navigation.paths[spot.place] = spot.path
  }

  func forget() { stack.forget() }

  private func snapshotKind(_ spot: HistorySnapshotSpot<Spot>) -> HistorySnapshotKey.Kind {
    switch spot {
    case .spot(let value): .spot(value)
    case .pageSub(let value, let depth): .pageSub(value, depth)
    }
  }
}

private struct HistoryRecorder: ViewModifier {
  let model: PaneModel
  let recording: Bool
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.onChange(of: model.navigation.spot(among: app.tabs), initial: true) { _, spot in
      if recording { model.history.saw(spot) }

      model.conversations.leave(for: spot.path)
    }
  }
}
