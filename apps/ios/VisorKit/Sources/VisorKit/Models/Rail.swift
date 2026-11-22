/// The web's rail as Settings, Sidebar arranges it, ported from `packages/shared/src/views.ts`:
/// its views in the owner's order, split into groups by dividers. `rail.fixtures.json` holds both to
/// the same cases.
public enum Rail {
  public static let divider = "divider"

  /// The views in the web's menu order, which a view the owner's order never lists follows.
  public static let views = [
    "chat", "projects", "conversation", "todos", "calendar", "code", "github", "jira", "bot", "servers", "usage",
  ]

  public static let defaultOrder = [
    "chat", "bot", divider, "conversation", "todos", "calendar", "jira", divider, "projects", "code", "github",
    divider, "servers", "usage",
  ]

  /// Whether a view is offered: on, as Chats and Development always are, with what it reads there.
  public static func shown(_ view: String, off: [String], gh: Bool, jira: Bool) -> Bool {
    let on = view == "chat" || view == "conversation" || !off.contains(view)

    return on && (view != "github" || gh) && (view != "jira" || jira)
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

  /// The owner's order without what this build doesn't know, each view once, then any it never listed.
  static func arranged(_ order: [String]?) -> [String] {
    let known = (order ?? defaultOrder).filter { $0 == divider || views.contains($0) }
    var listed: [String] = []

    for entry in known where entry == divider || !listed.contains(entry) { listed.append(entry) }

    return listed + views.filter { !listed.contains($0) }
  }
}
