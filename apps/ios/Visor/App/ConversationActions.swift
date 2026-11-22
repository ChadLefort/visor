import AppIntents
import Foundation
import VisorKit

/// What the lists, Needs you and notifications do to a conversation, each saying when it failed.
extension AppModel {
  func act(_ action: NeedRow.Action, on row: NeedRow) {
    switch action.id {
    case NeedRow.Action.approve:
      if let key = row.conversation { approve(key) }
    case NeedRow.Action.snooze:
      if let key = row.conversation {
        actOnNeed("Couldn't snooze") {
          try await $0.snooze(key, until: .now.addingTimeInterval(NeedRow.Action.snoozeLength))
        }
      }
    case NeedRow.Action.dismiss:
      if let dismissal = action.dismissal { actOnNeed("Couldn't dismiss") { try await $0.dismissNeed(dismissal) } }
    default:
      if action.isReply, let key = row.conversation, let answer = action.answer {
        actOnNeed("Couldn't reply") { try await $0.sendMessage(answer, to: key) }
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
    try await client.approve(key)
    // Siri's Needs you snippet draws again without the row.
    NeedsSnippetIntent.reload()
    live.refreshNeeds()
  }

  func stop(_ key: String) {
    perform("Couldn't stop") { try await $0.stop(key) }
  }

  func snooze(_ key: String, until: Date) {
    perform("Couldn't snooze") { try await $0.snooze(key, until: until) }
  }

  /// Wakes a snoozed conversation now.
  func unsnooze(_ key: String) {
    perform("Couldn't wake the chat") { try await $0.snooze(key, until: nil) }
  }

  func pin(_ key: String, _ pinned: Bool) {
    perform(pinned ? "Couldn't pin" : "Couldn't unpin") { try await $0.pin(key, pinned) }
  }

  func rename(_ key: String, to title: String) {
    perform("Couldn't rename") { try await $0.rename(key, to: title) }
  }

  /// Stops a conversation and takes it out of the lists, as the web's Remove chat does.
  func remove(_ key: String) {
    perform("Couldn't remove the chat") { try await $0.remove(key) }
  }

  func archive(_ key: String, _ archived: Bool = true) {
    perform(archived ? "Couldn't archive" : "Couldn't unarchive") { try await $0.archive(key, archived) }
  }
}
