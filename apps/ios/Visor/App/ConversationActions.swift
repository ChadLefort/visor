import AppIntents
import Foundation
import VisorKit

extension AppModel {
  func act(_ action: NeedRow.Action, on row: NeedRow) {
    switch action.id {
    case NeedRow.Action.approve:
      if let key = row.conversation, let stage = action.stage { approve(key, stage: stage) }
    case NeedRow.Action.snooze:
      if let key = row.conversation {
        perform("Couldn't snooze") {
          try await $0.snooze(key, until: .now.addingTimeInterval(NeedRow.Action.snoozeLength))
        }
      }
    case NeedRow.Action.dismiss:
      if let dismissal = action.dismissal { perform("Couldn't dismiss") { try await $0.dismissNeed(dismissal) } }
    default:
      if action.isReply, let key = row.conversation, let answer = action.answer {
        perform("Couldn't reply") { try await $0.sendMessage(answer, to: key) }
      }
    }
  }

  func approve(_ key: String, stage: String) {
    perform("Couldn't approve") { try await self.approve(key, stage: stage, on: $0) }
  }

  /// Starts the stage a conversation waits on, named as the owner saw it, so one that came after
  /// isn't started in its place. Every Approve comes here: Needs you, the conversation, the Live
  /// Activity, widgets, Siri and notifications.
  func approve(_ key: String, stage: String, on client: VisorClient) async throws {
    try await client.approve(key, stage: stage)
    NeedsSnippetIntent.reload()
  }

  func stop(_ key: String) {
    perform("Couldn't stop") { try await $0.stop(key) }
  }

  func snooze(_ key: String, until: Date) {
    perform("Couldn't snooze") { try await $0.snooze(key, until: until) }
  }

  func unsnooze(_ key: String) {
    perform("Couldn't wake the chat") { try await $0.snooze(key, until: nil) }
  }

  func pin(_ key: String, _ pinned: Bool) {
    perform(pinned ? "Couldn't pin" : "Couldn't unpin") { try await $0.pin(key, pinned) }
  }

  func rename(_ key: String, to title: String) {
    perform("Couldn't rename") { try await $0.rename(key, to: title) }
  }

  func remove(_ key: String) {
    perform("Couldn't remove the chat") { try await $0.remove(key) }
  }

  func deleteLocalTask(_ task: LocalTask) {
    perform("Couldn't delete the local task") { try await $0.deleteLocalTask(task.id, revision: task.revision) }
  }

  func archive(_ key: String, _ archived: Bool = true) {
    perform(archived ? "Couldn't archive" : "Couldn't unarchive") { try await $0.archive(key, archived) }
  }

  func markDone(_ key: String) {
    perform("Couldn't mark it done") { try await $0.finish(key) }
  }

  func continueAsChat(_ key: String) {
    perform("Couldn't continue it as a chat") { try await $0.continueAsChat(key) }
  }

  func move(_ key: String, toProject folder: String) {
    perform("Couldn't move it to the project") { try await $0.move(key, toProject: folder) }
  }

  func restoreNeed(_ key: String) {
    perform("Couldn't restore it to Needs you") { try await $0.restoreNeed(key) }
  }
}
