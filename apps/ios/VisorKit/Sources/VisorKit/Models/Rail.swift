/// The rail as Settings, Sidebar arranges it, ported from `packages/shared/src/views.ts`: the web's
/// views and the phone's own places in the owner's order, split into groups by dividers.
/// `rail.fixtures.json` holds both to the same cases.
public enum Rail {
  /// A view as the rail lists it: always on when it's locked, and offered only where what it reads is.
  struct View: Decodable, Sendable {
    let id: String
    let locked: Bool
    /// `gh` or `jira`.
    let needs: String?
  }

  static var divider: String { Contract.shared.rail.divider }

  /// The views in the web's menu order, which a view the owner's order never lists follows.
  static var views: [String] { Contract.shared.rail.views.map(\.id) }

  static var defaultOrder: [String] { Contract.shared.rail.defaultOrder }

  /// Whether a view is offered: on, as Chats and Development always are, with what it reads there.
  public static func shown(_ view: String, off: [String], gh: Bool, jira: Bool) -> Bool {
    guard let entry = Contract.shared.rail.views.first(where: { $0.id == view }) else { return false }

    let on = entry.locked || !off.contains(view)

    return on && (entry.needs != "gh" || gh) && (entry.needs != "jira" || jira)
  }

  /// The rail's groups between dividers, without the views left out or a group left empty.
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

  /// The owner's order without what this build doesn't know, each view once, and any it never listed
  /// right after the nearest one before it in menu order, or first when none is.
  static func arranged(_ order: [String]?) -> [String] {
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
}

/// The rail's views and the owner's default arrangement, from the contract.
struct RailContract: Decodable, Sendable {
  let views: [Rail.View]
  let defaultOrder: [String]
  let divider: String
}
