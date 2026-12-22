/// The rail as Settings, Sidebar arranges it, ported from `packages/shared/src/navigation/views.ts`;
/// `rail.fixtures.json` holds both to the same cases.
public enum Rail {
  struct View: Decodable, Sendable {
    let id: String
    let note: String
    let locked: Bool
    let needs: String?
    let phone: Bool
  }

  public static var divider: String { Contract.shared.rail.divider }

  static var views: [String] { Contract.shared.rail.views.map(\.id) }

  static var defaultOrder: [String] { Contract.shared.rail.defaultOrder }

  public static func locked(_ view: String) -> Bool {
    Contract.shared.rail.views.first { $0.id == view }?.locked ?? false
  }

  public static func phoneOnly(_ view: String) -> Bool {
    Contract.shared.rail.views.first { $0.id == view }?.phone ?? false
  }

  public static func saved(_ order: [String]) -> [String] { order.filter { !phoneOnly($0) } }

  public static func note(_ view: String) -> String? {
    Contract.shared.rail.views.first { $0.id == view }?.note
  }

  public static func shown(_ view: String, off: [String], gh: Bool, jira: Bool) -> Bool {
    guard let entry = Contract.shared.rail.views.first(where: { $0.id == view }) else { return false }

    let on = entry.locked || !off.contains(view)

    return on && (entry.needs != "gh" || gh) && (entry.needs != "jira" || jira)
  }

  public static func groups(_ order: [String]?, shown: (String) -> Bool) -> [[String]] {
    var groups: [[String]] = [[]]

    for entry in arranged(order) {
      if entry == divider {
        groups.append([])
      } else if shown(entry) {
        groups[groups.count - 1].append(entry)
      }
    }

    return groups.filter { !$0.isEmpty }
  }

  public static func arranged(_ order: [String]?) -> [String] {
    var arranged: [String] = []

    for entry in order ?? defaultOrder where entry == divider || (views.contains(entry) && !arranged.contains(entry)) {
      arranged.append(entry)
    }

    for (index, id) in views.enumerated() where !arranged.contains(id) {
      let before = views[..<index].last { arranged.contains($0) }

      arranged.insert(id, at: before.flatMap { arranged.firstIndex(of: $0) }.map { $0 + 1 } ?? 0)
    }

    return arranged
  }

  // oxlint-disable-next-line visor/comments -- the rows were numbered when the list was drawn
  /// The order with its listed rows moved, each taking the unlisted entries after it along. Rows numbered for another
  /// order, one that changed during a drag, leave this one as it is.
  public static func rebuilt(_ order: [String], rows: [Int], listed: (String) -> Bool) -> [String] {
    guard rows.sorted() == order.indices.filter({ listed(order[$0]) }) else { return order }

    let lead = order.prefix { !listed($0) }

    return Array(lead) + rows.flatMap { at in [order[at]] + order[(at + 1)...].prefix { !listed($0) } }
  }
}

struct RailContract: Decodable, Sendable {
  let views: [Rail.View]
  let defaultOrder: [String]
  let divider: String
}
