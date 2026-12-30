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

  func change(
    _ app: AppModel, busy: Binding<Bool>, _ what: String,
    _ action: @escaping (VisorClient) async throws -> MemoryOverview
  ) {
    busy.wrappedValue = true

    Task {
      defer { busy.wrappedValue = false }

      await change(app, what, action)
    }
  }

  func turn(_ on: Bool, _ memory: MemorySummary? = nil, busy: Binding<Bool> = .constant(false), in app: AppModel) {
    change(app, busy: busy, "Couldn't turn \(memory?.name ?? "memory") \(on ? "on" : "off")") {
      try await $0.turnMemory(memory?.id, on: on)
    }
  }
}
