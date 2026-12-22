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
    case NeedRow.Action.mute:
      if let dismissal = action.dismissal {
        perform("Couldn't stop suggesting it") { try await $0.dismissNeed(dismissal) }
      }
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
    Surfaces.approved()
  }

  func stop(_ key: String) {
    perform("Couldn't stop") { try await $0.stop(key) }
  }

  func snooze(_ key: String, until: Date) {
    perform(.snooze(key, until: until))
  }

  func rename(_ key: String, to title: String) {
    perform("Couldn't rename") { try await $0.rename(key, to: title) }
  }

  func remove(_ key: String) {
    perform(.remove(key))
  }

  func deleteLocalTask(_ task: LocalTask) {
    perform(.deleteLocalTask(task))
  }

  func perform(_ request: ClientRequest) {
    Task { await attempt(request.failure, request.mutation) }
  }

  func performEach(_ requests: [(name: String, request: ClientRequest)]) {
    guard let client, let failure = requests.first?.request.failure else { return }

    Task {
      let failed = await withTaskGroup(of: String?.self) { group in
        for (name, request) in requests {
          group.addTask {
            do {
              try await self.queries.mutate(request.mutation)

              return nil
            } catch {
              return VisorError.reaching(client.host, failed: error).map { "\(name) (\($0.message))" }
            }
          }
        }

        var list: [String] = []

        for await item in group {
          if let item { list.append(item) }
        }

        return list
      }

      if !failed.isEmpty { self.failure = "\(failure): \(failed.joined(separator: ", "))." }
    }
  }

  func continueAsChat(_ key: String) {
    perform("Couldn't continue it as a chat") { try await $0.continueAsChat(key) }
  }

  func move(_ key: String, toProject directory: String) {
    perform("Couldn't move it to the project") { try await $0.move(key, toProject: directory) }
  }

  func restoreNeed(_ key: String) {
    perform("Couldn't restore it to Needs you") { try await $0.restoreNeed(key) }
  }
}

struct ClientRequest: Sendable {
  let failure: String
  let mutation: Mutation<Void>

  init(failure: String, mutation: Mutation<Void>) {
    self.failure = failure
    self.mutation = mutation
  }

  init(failure: String, _ send: @escaping @Sendable (VisorClient) async throws -> Void) {
    self.init(failure: failure, mutation: Mutation(send))
  }

  static func snooze(_ key: String, until: Date?) -> Self {
    Self(failure: until == nil ? "Couldn't wake the chat" : "Couldn't snooze") {
      try await $0.snooze(key, until: until)
    }
  }

  static func snooze(_ key: String, preset: SnoozePreset) -> Self {
    Self(failure: "Couldn't snooze") { try await $0.snooze(key, until: preset.until()) }
  }

  static func pin(_ key: String, _ pinned: Bool) -> Self {
    Self(failure: pinned ? "Couldn't pin" : "Couldn't unpin") { try await $0.pin(key, pinned) }
  }

  static func archive(_ key: String, _ archived: Bool) -> Self {
    Self(failure: archived ? "Couldn't archive" : "Couldn't unarchive", mutation: ChatsService.archive(key, archived))
  }

  static func markDone(_ key: String) -> Self {
    Self(failure: "Couldn't mark it done") { try await $0.finish(key) }
  }

  static func remove(_ key: String) -> Self {
    Self(failure: "Couldn't remove the chat") { try await $0.remove(key) }
  }

  static func remove(_ key: String, runs: Bool, seen: [String]) -> Self {
    Self(failure: "Couldn't remove the chat") { client in
      let stayed = try await client.remove(key, runs: runs, seen: seen)

      if !stayed.isEmpty { throw VisorError(status: 0, message: stayed.joined(separator: " ")) }
    }
  }

  static func deleteLocalTask(_ task: LocalTask) -> Self {
    Self(failure: "Couldn't delete the local task") { try await $0.deleteLocalTask(task.id, revision: task.revision) }
  }
}
