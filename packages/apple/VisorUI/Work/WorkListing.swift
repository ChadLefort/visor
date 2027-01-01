import Foundation
import VisorKit

struct WorkListing {
  static let unsortedKey = "unsorted"

  let board: WorkBoard
  let menu: [ConversationFilters.Heading]

  init(_ dashboard: Dashboard, query: String, chosen: Set<String>, waiting: [String], order: [String], foldsRuns: Bool)
  {
    let waitingSet = Set(waiting)
    let names = Dictionary((dashboard.projects ?? []).map { ($0.path, $0.name) }) { first, _ in first }
    let searched = { (item: Ticket) in item.matches(query) { names[$0] } }
    let narrowed = Self.searching(query: query, chosen: chosen)
    let board = { (keep: (Ticket) -> Bool) in
      WorkBoard(dashboard, keeping: keep, waiting: waiting, order: order, narrowed: narrowed)
    }
    let all = board { _ in true }
    let items = all.items
    let options = ConversationFilters.work.options(items, chosen: chosen, projects: dashboard.projects ?? [])

    if narrowed {
      self.board = board { searched($0) && options.keeps($0, chosen: chosen, waiting: waitingSet) }
    } else {
      let folded = foldsRuns ? dashboard.runsFolded(under: Set(items.map(\.key))) : []

      self.board = folded.isEmpty ? all : board { !folded.contains($0.key) }
    }
    menu = options.menu(items.filter(searched), chosen: chosen, waiting: waitingSet)
  }

  static func searching(query: String, chosen: Set<String>) -> Bool {
    !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !chosen.isEmpty
  }

  func shown(_ folds: Folds, showAll: Bool) -> [Ticket] {
    let needs = folds.needs(board.needs, showAll: showAll)
    let pinned = folds.contains(Folds.pinned) ? [] : board.pinned
    let unsorted = folds.contains(Self.unsortedKey) ? [] : board.unsorted
    let projects = board.projects.filter { !folds.contains($0.project.path) }.flatMap(\.rows)
    let snoozed = folds.contains(Folds.snoozed) ? [] : board.snoozed

    return needs + pinned + unsorted + projects + snoozed
  }
}
