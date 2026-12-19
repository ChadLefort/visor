import SwiftUI
import VisorKit

extension Resource where Value == MemoryOverview {
  func read(_ client: VisorClient?) async { await load(client) { try await $0.memoryOverview() } }

  @discardableResult
  func change(_ app: AppModel, _ what: String, _ action: (VisorClient) async throws -> MemoryOverview) async -> Bool {
    guard let next = await app.attempt(what, action) else {
      await read(app.client)

      return false
    }

    set(next)

    return true
  }
}
