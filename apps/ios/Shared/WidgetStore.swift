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
  var updated: Date

  static let empty = WidgetSnapshot(needs: [], needCount: 0, running: [], updated: .distantPast)
}

enum WidgetStore {
  private static let key = "widgetSnapshot"

  private static var defaults: UserDefaults? {
    (Bundle.main.object(forInfoDictionaryKey: "VisorAppGroup") as? String).flatMap(UserDefaults.init(suiteName:))
  }

  static func read() -> WidgetSnapshot {
    guard let data = defaults?.data(forKey: key),
      let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    else { return .empty }

    return snapshot
  }

  /// Saves the snapshot and says whether it changed, so the app only reloads widgets when it did.
  static func write(_ snapshot: WidgetSnapshot) -> Bool {
    var compared = snapshot

    compared.updated = read().updated

    guard compared != read(), let data = try? JSONEncoder().encode(snapshot) else { return false }

    defaults?.set(data, forKey: key)

    return true
  }
}
