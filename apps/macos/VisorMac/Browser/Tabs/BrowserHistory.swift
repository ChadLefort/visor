import Foundation
import VisorKit

enum BrowserHistory {
  struct Visit: Codable, Hashable, Identifiable {
    let url: String
    let title: String
    let icon: String?

    var id: String { url }
  }

  private static let key = AccountDefaults.key("browser.history")
  private static let limit = 100

  static func visits() -> [Visit] {
    UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([Visit].self, from: $0) } ?? []
  }

  static func remember(_ address: URL, title: String?, icon: String?) {
    guard ["http", "https"].contains(address.scheme?.lowercased() ?? "") else { return }

    let url = address.absoluteString
    let previous = visits()
    let known = previous.first { $0.url == url }
    let visit = Visit(
      url: url, title: title.flatMap { $0.isEmpty ? nil : $0 } ?? known?.title ?? "", icon: icon ?? known?.icon)
    let next = Array(([visit] + previous.filter { $0.url != url }).prefix(limit))

    if let data = try? JSONEncoder().encode(next) { UserDefaults.standard.set(data, forKey: key) }
  }
}
