import SwiftUI
import VisorKit

extension View {
  func conversationMenu(_ item: Ticket) -> some View { modifier(ConversationMenu(item: item)) }
}

private struct ConversationMenu: ViewModifier {
  let item: Ticket
  @State private var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    content
      .contextMenu {
        ConversationActionItems(item: item, prompt: $prompt)
      } preview: {
        ConversationPreview(item: item)
      }
      .conversationPrompts(item, prompt: $prompt)
  }
}

struct ConversationActionsMenu: View {
  @Environment(\.dismiss) private var dismiss
  let item: Ticket
  @State private var prompt: ConversationPrompt?

  var body: some View {
    Menu("Actions", systemImage: "ellipsis") {
      ConversationActionItems(item: item, prompt: $prompt)
    }
    .conversationPrompts(item, prompt: $prompt, removed: { dismiss() })
  }
}

private struct ConversationActionItems: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  @Binding var prompt: ConversationPrompt?

  var body: some View {
    let pinned = app.dashboard?.pinned(item.key) ?? false

    Section {
      Button(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin") { app.pin(item.key, !pinned) }

      if item.snoozed != nil {
        Button("Unsnooze", systemImage: "alarm.waves.left.and.right") { app.unsnooze(item.key) }
      } else {
        Menu("Snooze", systemImage: "alarm") {
          SnoozeOptions(key: item.key)
          Button("Pick a time", systemImage: "calendar") { prompt = .snooze }
        }
      }

      if item.isChat {
        Button("Rename", systemImage: "pencil") { prompt = .rename }
      }

      if let key = item.shownKey {
        Button("Copy \(key)", systemImage: "doc.on.doc") { UIPasteboard.general.string = key }
      }
    }

    Section { FlowActionItems(item: item) }

    Section {
      if item.status == .running {
        Button("Stop", systemImage: "stop") { app.stop(item.key) }
      }

      Button(
        item.isArchived ? "Unarchive" : "Archive", systemImage: item.isArchived ? "tray.and.arrow.up" : "archivebox"
      ) {
        app.archive(item.key, !item.isArchived)
      }

      if app.dashboard?.localTask(item.key) != nil {
        Button("Delete local task", systemImage: "trash", role: .destructive) { prompt = .deleteTask }
      } else {
        Button(item.isChat ? "Remove chat" : "Remove", systemImage: "trash", role: .destructive) {
          prompt = app.dashboard?.hasRuns(item) == true ? .removeWithRuns : .remove
        }
      }
    }
  }
}

private struct FlowActionItems: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    if item.isChat {
      let projects = app.dashboard?.projects ?? []

      if item.repository == nil, !projects.isEmpty {
        Menu("Move to project", systemImage: "folder") {
          Section("It keeps this conversation and works in the project's folder.") {
            ForEach(projects) { project in
              Button(project.name, systemImage: "folder") { app.move(item.key, toProject: project.path) }
            }
          }
        }
      }
    } else {
      if item.status != .completed {
        Button("Mark done", systemImage: "checkmark.circle") { app.markDone(item.key) }
      }

      Button("Continue as chat", systemImage: "bubble.left.and.bubble.right") { app.continueAsChat(item.key) }
    }
  }
}

struct SnoozeOptions: View {
  @Environment(AppModel.self) private var app
  let key: String

  var body: some View {
    ForEach(SnoozePreset.all) { preset in
      Button(preset.label) { app.snooze(key, until: preset.until()) }
    }
  }
}

private struct ConversationPreview: View {
  let item: Ticket

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        StatusIcon(ticket: item)
        if let key = item.shownKey { Text(key).font(.mono(13)).foregroundStyle(Palette.dim) }
      }

      Text(item.summary).font(.headline).foregroundStyle(Palette.text).lineLimit(3)

      Text(item.question ?? item.statusLine).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(4)
    }
    .padding(16)
    .frame(width: 320, alignment: .leading)
    .background(Palette.panel)
  }
}
