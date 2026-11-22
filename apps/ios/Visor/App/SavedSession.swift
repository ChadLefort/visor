import Foundation
import VisorKit

/// The server this phone signs in to and its sign-in, kept across launches in the app group the share
/// extension reads too, and behind Face ID the password that signs in again when the session ends.
enum SavedSession {
  private static let passwordAccount = "password"

  static var saved: (server: Server, cookie: SessionCookie?)? {
    if let old = beforeAppGroup() {
      guard (try? keep(old.server, cookie: old.cookie)) != nil else { return old }

      Keychain.delete(oldCookieAccount)
      UserDefaults.standard.removeObject(forKey: AppPreferences.server)
    }

    return AppGroup.session?.load()
  }

  /// Checks the server, signing in with a password unless it trusts this device already, like the
  /// demo on loopback, and keeps the server and what signs in to it again. Nil where the server trusts
  /// this device.
  static func signIn(server: Server, username: String, password: String) async throws -> SessionCookie? {
    let probe = VisorClient(server: server, cookie: nil)
    let state: SessionState = try await probe.get("/api/session")
    var cookie: SessionCookie?

    if state.authenticated {
      // Another server's password mustn't sign in here later.
      Keychain.delete(passwordAccount)
    } else {
      cookie = try await probe.signIn(username: username, password: password)
      // Without a passcode the Keychain won't keep it behind Face ID; signing in still works, and
      // the owner signs in by hand when the session ends.
      try? Keychain.write(Data(password.utf8), for: passwordAccount, protected: true)
    }

    try keep(server, cookie: cookie)

    return cookie
  }

  static func keep(_ server: Server, cookie: SessionCookie?) throws {
    guard let session = AppGroup.session else { throw VisorError(status: 0, message: "This build has no app group.") }

    try session.save(server: server, cookie: cookie)
  }

  /// The saved password, once Face ID allows it.
  static func password() -> String? {
    Keychain.read(passwordAccount, prompt: "Sign in to Visor again").map { String(decoding: $0, as: UTF8.self) }
  }

  static func forget() {
    Keychain.delete(passwordAccount)
    AppGroup.session?.clear()
  }

  // Builds before the app group kept the sign-in kept the server in the app's defaults and the cookie
  // in its own Keychain item. They move on the first launch that can write the app group.
  private static let oldCookieAccount = "session"

  private static func beforeAppGroup() -> (server: Server, cookie: SessionCookie?)? {
    guard
      let data = UserDefaults.standard.data(forKey: AppPreferences.server),
      let server = try? JSONDecoder().decode(Server.self, from: data)
    else { return nil }

    return (server, Keychain.read(oldCookieAccount).flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) })
  }
}
