import Foundation
import VisorKit

/// What Siri and Spotlight read from this phone's own Visor. Siri may start the app in the background
/// before the dashboard stream has anything, so what an answer depends on is read fresh.
enum SiriData {
  static func client() throws -> VisorClient {
    guard let client = AppModel.shared.homeClient else {
      throw VisorError(status: 401, message: "Open Visor to sign in.")
    }

    return client
  }

  /// The dashboard the stream already holds, or a fresh read when there's none yet or it's `fresh`.
  static func dashboard(fresh: Bool = false) async throws -> Dashboard {
    let app = AppModel.shared

    if !fresh, app.viewing == nil, let dashboard = app.dashboard { return dashboard }

    return try await client().get("/api/dashboard")
  }

  static func needs() async throws -> Needs {
    try await client().get(VisorClient.path("/api/needs", ["timeZone": TimeZone.current.identifier]))
  }

  /// A conversation by its key, archived ones included, as Visor has it now.
  static func conversation(_ key: String) async throws -> Ticket {
    guard let ticket = try await dashboard(fresh: true).conversation(key) else {
      throw VisorError(status: 404, message: "That conversation isn't in Visor anymore.")
    }

    return ticket
  }
}

extension AppModel {
  /// Opens something Siri or Spotlight found, on this phone's own Visor, where it lives.
  func openFound(_ link: DeepLink) {
    switchHome()
    open(link)
  }
}
