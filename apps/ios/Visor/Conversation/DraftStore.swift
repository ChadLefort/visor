import Foundation

/// Keeps unsent composer drafts per conversation or terminal pane across navigation and relaunches.
@MainActor
final class DraftStore {
  static let shared = DraftStore()

  private static let storageKey = "visor.composer.drafts"
  private static let maxEntries = 64

  private var drafts: [String: String]
  private var order: [String]

  private init() {
    let saved = UserDefaults.standard.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]

    drafts = saved
    order = Array(saved.keys)
  }

  static func chatKey(_ key: String, instance: String?) -> String {
    "chat:\(instance ?? "home"):\(key)"
  }

  static func terminalKey(server: String?, session: String, block: String) -> String {
    "terminal:\(server ?? "home"):\(session):\(block)"
  }

  func draft(for key: String) -> String {
    drafts[key] ?? ""
  }

  func set(_ text: String, for key: String) {
    if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      guard drafts.removeValue(forKey: key) != nil else { return }

      order.removeAll { $0 == key }
      persist()

      return
    }

    guard drafts[key] != text else { return }

    drafts[key] = text
    order.removeAll { $0 == key }
    order.append(key)

    while order.count > Self.maxEntries {
      let oldest = order.removeFirst()

      drafts.removeValue(forKey: oldest)
    }

    persist()
  }

  private func persist() {
    UserDefaults.standard.set(drafts, forKey: Self.storageKey)
  }
}
