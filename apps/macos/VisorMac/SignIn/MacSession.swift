import Foundation
import VisorKit

nonisolated enum AppGroup {
  private static let themeKey = "theme"

  static let session: MacSession? = MacSession()

  static var theme: VisorTheme? {
    UserDefaults.standard.data(forKey: themeKey).flatMap { try? JSONDecoder().decode(VisorTheme.self, from: $0) }
  }

  static func save(_ theme: VisorTheme) {
    UserDefaults.standard.set(try? JSONEncoder().encode(theme), forKey: themeKey)
  }
}

nonisolated struct MacSession: Sendable {
  private struct Saved: Codable {
    let server: Server
    let cookie: SessionCookie?
  }

  private let item = KeychainItem.app("session")

  func save(server: Server, cookie: SessionCookie?) throws {
    try item.write(
      JSONEncoder().encode(Saved(server: server, cookie: cookie)), protection: .afterFirstUnlockThisDeviceOnly)
  }

  func load() -> (server: Server, cookie: SessionCookie?)? {
    guard let saved = item.read().flatMap({ try? JSONDecoder().decode(Saved.self, from: $0) }) else { return nil }

    return (saved.server, saved.cookie)
  }

  func clear() {
    item.delete()
  }
}
