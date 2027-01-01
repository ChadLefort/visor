import Foundation
import VisorKit

struct ChatListing {
  static let chatsKey = "chats"

  struct Sections {
    let needs: [Ticket]
    let pinned: [Ticket]
    let chats: [Ticket]
    let snoozed: [Ticket]

    var items: [Ticket] { needs + pinned + chats + snoozed }
  }

  let sections: Sections
  let menu: [ConversationFilters.Heading]

  init(_ dashboard: Dashboard, query: String, chosen: Set<String>, waiting: [String], foldsRuns: Bool) {
    let waitingSet = Set(waiting)
    let matches = { (item: Ticket) in
      query.isEmpty || item.summary.localizedStandardContains(query) || item.key.localizedStandardContains(query)
    }
    let sections = { (keep: (Ticket) -> Bool) in Self.sections(dashboard, waiting: waiting, keeping: keep) }
    let items = sections { _ in true }.items
    let options = ConversationFilters.chats.options(items, chosen: chosen, projects: [])
    let folded =
      foldsRuns && query.isEmpty && chosen.isEmpty ? dashboard.runsFolded(under: Set(items.map(\.key))) : []

    self.sections = sections {
      matches($0) && options.keeps($0, chosen: chosen, waiting: waitingSet) && !folded.contains($0.key)
    }
    menu = options.menu(sections(matches).items, chosen: chosen, waiting: waitingSet)
  }

  func shown(_ folds: Folds, showAll: Bool) -> [Ticket] {
    let needs = folds.needs(sections.needs, showAll: showAll)
    let pinned = folds.contains(Folds.pinned) ? [] : sections.pinned
    let chats = folds.contains(Self.chatsKey) ? [] : sections.chats
    let snoozed = folds.contains(Folds.snoozed) ? [] : sections.snoozed

    return needs + pinned + chats + snoozed
  }

  private static func sections(_ dashboard: Dashboard, waiting: [String], keeping keep: (Ticket) -> Bool) -> Sections {
    let open = dashboard.conversations.filter { !$0.isArchived && keep($0) }
    let free = { (item: Ticket) in !waiting.contains(item.key) && item.snoozed == nil }
    let byKey = Dictionary(open.map { ($0.key, $0) }) { first, _ in first }
    let chats = dashboard.section(Dashboard.Section.chats).compactMap { byKey[$0] }

    return Sections(
      needs: waiting.compactMap { key in open.first { $0.key == key } },
      pinned: dashboard.pinned(among: open.filter(free)),
      chats: chats.filter { free($0) && !dashboard.pinned($0.key) },
      snoozed: chats.filter { $0.snoozed != nil })
  }
}
