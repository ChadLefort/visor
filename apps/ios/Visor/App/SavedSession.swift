import Foundation
import VisorKit

/// The server this phone signs in to and its sign-in, kept across launches: the server in the app's
/// defaults, and in the Keychain the session cookie and, behind Face ID, the password that signs in
/// again when the session ends. It also hands the share extension its copy, and takes it back.
enum SavedSession {
  struct SignedIn {
    /// Nil where the server trusts this device.
    let cookie: SessionCookie?
    /// Why the share extension couldn't have the sign-in, which leaves the app signed in.
    let shareProblem: String?
  }

  private static let cookieAccount = "session"
  private static let passwordAccount = "password"

  static var server: Server? {
    UserDefaults.standard.data(forKey: AppPreferences.server).flatMap {
      try? JSONDecoder().decode(Server.self, from: $0)
    }
  }

  static var cookie: SessionCookie? {
    Keychain.read(cookieAccount).flatMap { try? JSONDecoder().decode(SessionCookie.self, from: $0) }
  }

  /// Checks the server, signing in with a password unless it trusts this device already, like the
  /// demo on loopback, and keeps the server and what signs in to it again.
  static func signIn(server: Server, username: String, password: String) async throws -> SignedIn {
    let probe = VisorClient(server: server, cookie: nil)
    let state: SessionState = try await probe.get("/api/session")
    var cookie: SessionCookie?

    if state.authenticated {
      // Another server's password mustn't sign in here later.
      forget()
    } else {
      cookie = try await probe.signIn(username: username, password: password)
      try Keychain.write(try JSONEncoder().encode(cookie), for: cookieAccount)
      // Without a passcode the Keychain won't keep it behind Face ID; signing in still works, and
      // the owner signs in by hand when the session ends.
      try? Keychain.write(Data(password.utf8), for: passwordAccount, protected: true)
    }

    UserDefaults.standard.set(try JSONEncoder().encode(server), forKey: AppPreferences.server)

    return SignedIn(cookie: cookie, shareProblem: share(server, cookie: cookie))
  }

  /// Hands the share extension what signs in to this phone's own Visor; why it couldn't, or nil.
  static func share(_ server: Server, cookie: SessionCookie?) -> String? {
    do {
      try AppGroup.session?.save(server: server, cookie: cookie)

      return nil
    } catch {
      return "Share to Visor isn't signed in: \(error.localizedDescription)"
    }
  }

  /// The saved password, once Face ID allows it.
  static func password() -> String? {
    Keychain.read(passwordAccount, prompt: "Sign in to Visor again").map { String(decoding: $0, as: UTF8.self) }
  }

  static func forget() {
    Keychain.delete(cookieAccount)
    Keychain.delete(passwordAccount)
    AppGroup.session?.clear()
  }
}
