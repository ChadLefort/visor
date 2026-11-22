import Foundation
import VisorKit

/// What the widgets show, which the app writes to the app group whenever the dashboard changes.
nonisolated struct WidgetSnapshot: Codable, Hashable {
  struct Item: Codable, Hashable, Identifiable {
    let key: String
    let title: String
    let detail: String
    /// What it waits on, or that it runs, for its mark.
    let state: ActivityStatus

    var id: String { key }
  }

  /// The most needs the large Needs you widget lists.
  static let maxNeeds = 6
  /// The most runs the Working widget lists.
  static let maxRunning = 3

  var needs: [Item]
  var needCount: Int
  var running: [Item]

  static let empty = WidgetSnapshot(needs: [], needCount: 0, running: [])
}
