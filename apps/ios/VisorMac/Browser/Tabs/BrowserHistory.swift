import Foundation
import VisorKit

enum BrowserHistory {
  struct Visit: Codable, Hashable, Identifiable {
    let url: String
    let title: String

    var id: String { url }
  }

  private static let key = AccountDefaults.key("browser.history")
  private static let limit = 100

  static func visits() -> [Visit] {
    UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([Visit].self, from: $0) } ?? []
  }

  static func remember(_ address: URL, title: String?) {
    guard ["http", "https"].contains(address.scheme?.lowercased() ?? "") else { return }

    let url = address.absoluteString
    let previous = visits()
    let known = previous.first { $0.url == url }
    let visit = Visit(url: url, title: title.flatMap { $0.isEmpty ? nil : $0 } ?? known?.title ?? "")
    let next = Array(([visit] + previous.filter { $0.url != url }).prefix(limit))

    if let data = try? JSONEncoder().encode(next) { UserDefaults.standard.set(data, forKey: key) }
  }

  static func matching(_ typed: String, current: URL?) -> [Visit] {
    let text = typed.trimmingCharacters(in: .whitespaces).lowercased()
    let others = visits().filter { $0.url != current?.absoluteString }

    guard !text.isEmpty else { return Array(others.prefix(8)) }

    return Array(others.filter { $0.url.lowercased().contains(text) || $0.title.lowercased().contains(text) }.prefix(8))
  }

  // oxlint-disable-next-line visor/comments -- URL parsing reads localhost:3000 as a scheme
  /// `localhost:3000` is a host and port, not a scheme, so it gets http, as does a bare host.
  static func address(_ typed: String) -> URL? {
    let value = typed.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !value.isEmpty else { return nil }

    let hostAndPort = value.prefixMatch(of: /[^\/:\s]+:[0-9]+(?:[\/?#]|$)/) != nil
    let schemed = !hostAndPort && value.prefixMatch(of: /[A-Za-z][A-Za-z0-9+.\-]*:/) != nil
    let url = URL(string: schemed ? value : "http://" + value)

    guard let url, ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host() != nil else { return nil }

    return url
  }
}
