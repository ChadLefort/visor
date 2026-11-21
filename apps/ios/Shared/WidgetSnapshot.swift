import Foundation

/// What the widgets show, which the app writes to the app group whenever the dashboard changes.
nonisolated struct WidgetSnapshot: Codable, Hashable {
  struct Item: Codable, Hashable, Identifiable {
    let key: String
    let title: String
    let detail: String
    /// approval, blocked, question, finished or running, for the row's mark.
    let kind: String

    var id: String { key }
  }

  var needs: [Item]
  var needCount: Int
  var running: [Item]

  static let empty = WidgetSnapshot(needs: [], needCount: 0, running: [])
}
