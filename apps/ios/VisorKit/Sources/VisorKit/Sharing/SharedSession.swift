import Foundation

/// The sign-in the app hands its share extension, which runs without the app: the server in the app
/// group's defaults, and the session cookie in the Keychain under the app group, which both targets
/// can read. The password that renews a session stays the app's own.
public struct SharedSession: Sendable {
  public let group: String
  private let cookieItem: KeychainItem

  private static let serverKey = "sharedServer"

  public init(group: String) {
    self.group = group
    cookieItem = .shared("session", group: group)
  }

  /// Keeps what signs in to the app's own Visor. A server that trusts this device, like the demo on
  /// loopback, has no cookie. The server goes in last, so a failed write leaves the extension signed
  /// out rather than holding a server it can't reach.
  public func save(server: Server, cookie: SessionCookie?) throws {
    let encoded = try JSONEncoder().encode(server)
    let data = try cookie.map { try JSONEncoder().encode($0) }

    clear()

    if let data { try cookieItem.write(data, protection: .afterFirstUnlockThisDeviceOnly) }

    defaults?.set(encoded, forKey: Self.serverKey)
  }

  public func load() -> (server: Server, cookie: SessionCookie?)? {
    guard
      let data = defaults?.data(forKey: Self.serverKey),
      let server = try? JSONDecoder().decode(Server.self, from: data)
    else { return nil }

    let cookie = cookieItem.read().flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) }

    return (server, cookie)
  }

  public func clear() {
    defaults?.removeObject(forKey: Self.serverKey)
    cookieItem.delete()
  }

  private var defaults: UserDefaults? { UserDefaults(suiteName: group) }
}
