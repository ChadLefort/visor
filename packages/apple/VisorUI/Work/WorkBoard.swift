import VisorKit

struct WorkBoard {
  struct ProjectRows: Identifiable {
    let project: Project
    let known: Bool
    let rows: [Ticket]

    var id: String { project.path }
  }

  let needs: [Ticket]
  let pinned: [Ticket]
  let unsorted: [Ticket]
  let projects: [ProjectRows]
  let snoozed: [Ticket]
  let order: [[String]]

  var isEmpty: Bool { needs.isEmpty && pinned.isEmpty && unsorted.isEmpty && projects.isEmpty && snoozed.isEmpty }
  var items: [Ticket] { needs + pinned + unsorted + projects.flatMap(\.rows) + snoozed }

  init(_ dashboard: Dashboard, keeping keep: (Ticket) -> Bool, waiting: [String], order: [String], narrowed: Bool) {
    let open = dashboard.conversations.filter { !$0.isArchived && keep($0) }
    let byKey = Dictionary(open.map { ($0.key, $0) }) { first, _ in first }
    let free = { (item: Ticket) in item.snoozed == nil && !waiting.contains(item.key) }
    let rows = { (keys: [String]) in keys.compactMap { byKey[$0] }.filter { free($0) && !dashboard.pinned($0.key) } }
    let known = Dictionary((dashboard.projects ?? []).map { ($0.path, $0) }) { first, _ in first }
    let place = { (path: String) in order.firstIndex(of: path) ?? order.count }

    let unsortedKeys = dashboard.section(Dashboard.Section.unsorted)

    needs = waiting.compactMap { byKey[$0] }
    pinned = dashboard.pinned(among: open.filter(free))
    unsorted = rows(unsortedKeys)
    snoozed = (unsortedKeys + dashboard.projectSections.flatMap(\.keys)).compactMap { byKey[$0] }.filter {
      $0.snoozed != nil
    }
    projects = dashboard.projectSections.enumerated()
      .sorted { (place($0.element.path), $0.offset) < (place($1.element.path), $1.offset) }
      .map { _, section in
        ProjectRows(
          project: known[section.path] ?? Project(path: section.path), known: known[section.path] != nil,
          rows: rows(section.keys))
      }
      .filter { !narrowed || !$0.rows.isEmpty }
    self.order = ProjectOrder.pinGroups(
      order, pinned: dashboard.pins?.compactMap { $0.kind == "project" ? $0.path : nil } ?? [])
  }
}
