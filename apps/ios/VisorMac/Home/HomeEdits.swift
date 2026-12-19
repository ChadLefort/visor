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

  func cards(_ app: AppModel) -> [HomeCard] { HomeGrid.phoneOrder(ahead ?? app.homeCards) }

  func change(_ next: [HomeCard], _ name: String, in app: AppModel, undo: UndoManager?) {
    let before = cards(app)

    guard next != before else { return }

    undo?.registerUndo(withTarget: self) { [app] edits in
      MainActor.assumeIsolated { edits.save(before, in: app) }
    }
    undo?.setActionName(name)
    save(next, in: app)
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
