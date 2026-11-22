import AppIntents
import Foundation
import VisorKit

/// What the lists, Needs you and notifications do to a conversation, each saying when it failed.
extension AppModel {
  static func path(_ key: String, _ action: String) -> String {
    "/api/tickets/\(VisorClient.escape(key))/\(action)"
  }

  func act(_ action: NeedRow.Action, on row: NeedRow) {
    switch action.id {
    case NeedRow.Action.approve:
      if let key = row.conversation { approve(key) }
    case NeedRow.Action.snooze:
      if let key = row.conversation {
        actOnNeed("Couldn't snooze") {
          try await self.snooze(key, until: .now.addingTimeInterval(NeedRow.Action.snoozeLength), on: $0)
        }
      }
    case NeedRow.Action.dismiss:
      if let dismissal = action.dismissal {
        actOnNeed("Couldn't dismiss") {
          try await $0.send("/api/needs/dismissals", ["add": JSONValue.array([dismissal])])
        }
      }
    default:
      if action.isReply, let key = row.conversation, let answer = action.answer {
        let body = OutgoingMessage(content: answer, images: nil, requestId: UUID().uuidString)

        actOnNeed("Couldn't reply") { try await $0.send(Self.path(key, "messages"), body) }
      }
    }
  }

  private func actOnNeed(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    Task {
      await attempt(what, action)
      live.refreshNeeds(after: .zero)
    }
  }

  func approve(_ key: String) {
    perform("Couldn't approve") { try await self.approve(key, on: $0) }
  }

  /// Starts the stage a conversation waits on, then reads Needs you again. Every Approve comes here:
  /// Needs you, the conversation, the Live Activity, Siri and notifications.
  func approve(_ key: String, on client: VisorClient) async throws {
    try await client.send(Self.path(key, "approve"))
    // Siri's Needs you snippet draws again without the row.
    NeedsSnippetIntent.reload()
    live.refreshNeeds()
  }

  func stop(_ key: String) {
    perform("Couldn't stop") { try await $0.send(Self.path(key, "stop")) }
  }

  func snooze(_ key: String, until: Date) {
    perform("Couldn't snooze") { try await self.snooze(key, until: until, on: $0) }
  }

  private func snooze(_ key: String, until: Date, on client: VisorClient) async throws {
    try await client.send("/api/conversations/snooze", ["key": key, "until": ISO8601.string(until)])
  }

  /// Wakes a snoozed conversation now.
  func unsnooze(_ key: String) {
    perform("Couldn't wake the chat") {
      try await $0.send("/api/conversations/snooze", ["key": JSONValue.string(key), "seconds": .null])
    }
  }

  func pin(_ key: String, _ pinned: Bool) {
    perform(pinned ? "Couldn't pin" : "Couldn't unpin") {
      try await $0.send(
        "/api/pins",
        ["pin": JSONValue.object(["kind": .string("item"), "key": .string(key)]), "pinned": .bool(pinned)])
    }
  }

  func rename(_ key: String, to title: String) {
    perform("Couldn't rename") { try await $0.send(Self.path(key, "title"), ["title": title]) }
  }

  /// Stops a conversation and takes it out of the lists, as the web's Remove chat does.
  func remove(_ key: String) {
    perform("Couldn't remove the chat") { try await $0.send(Self.path(key, "remove")) }
  }

  func archive(_ key: String, _ archived: Bool = true) {
    perform(archived ? "Couldn't archive" : "Couldn't unarchive") {
      try await $0.send("/api/conversations/archive", ArchiveRequest(key: key, archived: archived))
    }
  }

  /// Starts a chat and gives its key, to open it.
  func newChat(_ input: NewChat) async throws -> String {
    guard let client else { throw VisorError(status: 0, message: "Not connected.") }

    return try await client.startChat(input).key
  }
}
