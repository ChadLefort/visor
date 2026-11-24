import Foundation
import VisorKit

/// What Siri and Spotlight read from this phone's own Visor. Siri may start the app in the background
/// before the dashboard stream has anything, so what an answer depends on is read fresh.
enum SiriData {
  static func client() throws -> VisorClient { try AppModel.shared.ownClient() }

  static func dashboard(fresh: Bool = false) async throws -> Dashboard {
    if !fresh, let dashboard = AppModel.shared.ownDashboard { return dashboard }

    return try await client().dashboard()
  }

  static func needs() async throws -> Needs {
    try await client().needs()
  }

  static func conversation(_ key: String) async throws -> Ticket {
    guard let ticket = try await dashboard(fresh: true).conversation(key) else {
      throw VisorError(status: 404, message: "That conversation isn't in Visor anymore.")
    }

    return ticket
  }
}

extension AppModel {
  func openFound(_ link: DeepLink) {
    switchHome()
    open(link)
  }
}
