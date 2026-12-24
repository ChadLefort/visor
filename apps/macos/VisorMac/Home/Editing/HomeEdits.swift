import SwiftUI
import VisorKit

@Observable
final class HomeEdits {
  private enum Change {
    case cards([HomeCard])
    case defaults
  }

  private(set) var ahead: [HomeCard]?
  @ObservationIgnored private var waiting: Change?
  @ObservationIgnored private var resting: Task<Void, Never>?
  @ObservationIgnored private var saving: Task<Void, Never>?

  func cards(_ app: AppModel) -> [HomeCard] { HomeGrid.placed(ahead ?? app.homeCards, off: app.viewsOff) }

  func change(_ next: [HomeCard], _ name: String, in app: AppModel, undo: UndoManager?) {
    let before = cards(app)

    guard next != before else { return }

    // oxlint-disable-next-line visor/comments -- an UndoManager doesn't retain its target
    // The window's undo steps outlive this page, so every step here targets the app and holds the edits itself.
    undo?.registerUndo(withTarget: app) { [self] app in
      MainActor.assumeIsolated { save(before, in: app) }
    }
    undo?.setActionName(name)
    save(next, in: app)
  }

  func reset(in app: AppModel, undo: UndoManager?) {
    let before = cards(app)
    let corner = app.homeSources.usageCorner(app.dashboard)

    guard before != HomeCard.defaults || corner != .standard else { return }

    undo?.registerUndo(withTarget: app) { [self] app in
      MainActor.assumeIsolated {
        save(before, in: app)
        move(corner, in: app, undo: nil)
      }
    }
    undo?.setActionName("Reset Home")
    save(nil, in: app)
    move(.standard, in: app, undo: nil)
  }

  func move(_ corner: HomeUsageCorner, in app: AppModel, undo: UndoManager?) {
    let before = app.homeSources.usageCorner(app.dashboard)

    guard corner != before else { return }

    undo?.registerUndo(withTarget: app) { [self] app in
      MainActor.assumeIsolated { move(before, in: app, undo: nil) }
    }
    undo?.setActionName("Move Usage Ring")

    Task { await app.attempt("Couldn't move the usage ring") { _ in try await app.homeSources.save(corner) } }
  }

  func save(_ cards: [HomeCard]?, in app: AppModel, after pause: Duration? = nil) {
    ahead = cards ?? HomeCard.defaults
    waiting = cards.map(Change.cards) ?? .defaults
    resting?.cancel()

    guard let pause else { return flush(app) }

    resting = Task {
      try? await Task.sleep(for: pause)

      guard !Task.isCancelled else { return }

      flush(app)
    }
  }

  func flush(_ app: AppModel) {
    resting?.cancel()

    guard saving == nil, waiting != nil else { return }

    saving = Task {
      while let change = waiting {
        waiting = nil

        let cards: [HomeCard]? = if case .cards(let cards) = change { cards } else { nil }

        await app.attempt("Couldn't save Home") { _ in try await app.homeSources.save(cards) }
      }

      saving = nil
      ahead = nil
    }
  }
}
