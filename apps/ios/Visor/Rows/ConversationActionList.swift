import SwiftUI
import VisorKit

struct ConversationAction: Identifiable {
  enum Ids {
    static let pin = "pin"
    static let snooze = "snooze"
    static let unsnooze = "unsnooze"
    static let done = "done"
    static let archive = "archive"
    static let remove = "remove"
    static let deleteTask = "delete-task"
  }

  enum Perform {
    case run(() -> Void)
    case ask(ConversationPrompt)
    case choose(note: String?, [ConversationAction])
  }

  let id: String
  let label: String
  var symbol: String?
  var destructive = false
  let perform: Perform

  var runsAtOnce: Bool {
    if case .run = perform { return true }

    return false
  }
}

extension AppModel {
  func actions(for item: Ticket) -> [[ConversationAction]] {
    let pinned = dashboard?.pinned(item.key) ?? false
    var marking = [
      ConversationAction(
        id: ConversationAction.Ids.pin, label: pinned ? "Unpin" : "Pin", symbol: pinned ? "pin.slash" : "pin",
        perform: .run { self.pin(item.key, !pinned) }),
      item.snoozed == nil
        ? snoozeAction(item.key)
        : ConversationAction(
          id: ConversationAction.Ids.unsnooze, label: "Unsnooze", symbol: "alarm.waves.left.and.right",
          perform: .run { self.unsnooze(item.key) }),
    ]

    if item.isChat {
      marking.append(ConversationAction(id: "rename", label: "Rename", symbol: "pencil", perform: .ask(.rename)))
    }

    if let key = item.shownKey {
      marking.append(
        ConversationAction(
          id: "copy", label: "Copy \(key)", symbol: "doc.on.doc", perform: .run { UIPasteboard.general.string = key }))
    }

    return [marking, flowActions(item), endingActions(item)]
  }

  private func snoozeAction(_ key: String) -> ConversationAction {
    let presets = SnoozePreset.all.map { preset in
      ConversationAction(
        id: "snooze-\(preset.id)", label: preset.label, perform: .run { self.snooze(key, until: preset.until()) })
    }
    let pick = ConversationAction(id: "snooze-pick", label: "Pick a time", symbol: "calendar", perform: .ask(.snooze))

    return ConversationAction(
      id: ConversationAction.Ids.snooze, label: "Snooze", symbol: "alarm", perform: .choose(note: nil, presets + [pick])
    )
  }

  private func flowActions(_ item: Ticket) -> [ConversationAction] {
    guard !item.kind.hasStages else {
      let carry = ConversationAction(
        id: "continue", label: "Continue as chat", symbol: "bubble.left.and.bubble.right",
        perform: .run { self.continueAsChat(item.key) })
      let done = ConversationAction(
        id: ConversationAction.Ids.done, label: "Mark done", symbol: "checkmark.circle",
        perform: .run { self.markDone(item.key) })

      return item.status == .completed ? [carry] : [carry, done]
    }

    let projects = dashboard?.projects ?? []

    guard item.repository == nil, !projects.isEmpty else { return [] }

    let moves = projects.map { project in
      ConversationAction(
        id: "move-\(project.path)", label: project.name, symbol: "folder",
        perform: .run { self.move(item.key, toProject: project.path) })
    }

    return [
      ConversationAction(
        id: "move", label: "Move to project", symbol: "folder",
        perform: .choose(note: "It keeps this conversation and works in the project's folder.", moves))
    ]
  }

  private func endingActions(_ item: Ticket) -> [ConversationAction] {
    let archive = ConversationAction(
      id: ConversationAction.Ids.archive, label: item.isArchived ? "Unarchive" : "Archive",
      symbol: item.isArchived ? "tray.and.arrow.up" : "archivebox",
      perform: .run { self.archive(item.key, !item.isArchived) })
    let remove =
      dashboard?.localTask(item.key) != nil
      ? ConversationAction(
        id: ConversationAction.Ids.deleteTask, label: "Delete local task", symbol: "trash", destructive: true,
        perform: .ask(.deleteTask))
      : ConversationAction(
        id: ConversationAction.Ids.remove, label: item.isChat ? "Remove chat" : "Remove", symbol: "trash",
        destructive: true,
        perform: .ask(item.removeTakesRuns(among: dashboard?.conversations ?? []) ? .removeWithRuns : .remove))
    let stop = ConversationAction(id: "stop", label: "Stop", symbol: "stop", perform: .run { self.stop(item.key) })

    return (item.status == .running ? [stop] : []) + [archive, remove]
  }
}
