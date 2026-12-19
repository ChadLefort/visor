import SwiftUI
import VisorKit

enum ConversationPrompt: String, Identifiable {
  case rename, remove, removeWithRuns, deleteTask, snooze

  var id: String { rawValue }
}

extension View {
  func conversationPrompts(
    _ item: Ticket, prompt: Binding<ConversationPrompt?>, removed: @escaping () -> Void = {}
  ) -> some View {
    modifier(ConversationPrompts(item: item, prompt: prompt, removed: removed))
  }
}

enum RemovalWords {
  static let outcome = "Visor stops it and it leaves the list. Its files stay where they are."

  static func title(_ item: Ticket) -> String { item.isChat ? "Remove this chat?" : "Remove this conversation?" }

  static func title(_ items: [Ticket], runs: Bool) -> String {
    if let only = items.first, items.count == 1 {
      return runs ? "Remove this \(only.isChat ? "chat" : "conversation") and its runs?" : title(only)
    }

    let noun = items.allSatisfy(\.isChat) ? "chats" : "conversations"

    return "Remove \(items.count) \(noun)\(runs ? " and their runs" : "")?"
  }

  static func outcome(count: Int, runs: Bool, kept: Bool, tasks: Bool) -> String {
    guard count > 1 else {
      return outcome + (runs ? " Its runs leave with it." : "")
        + (kept ? " Its runs still working stay as conversations of their own." : "")
        + (tasks ? " Its local task is deleted too." : "")
    }

    return "Visor stops each one and they leave the list. Their files stay where they are."
      + (runs ? " Their runs leave with them." : "")
      + (kept ? " Runs still working stay as conversations of their own." : "")
      + (tasks ? " Their local tasks are deleted too." : "")
  }
}

private struct ConversationPrompts: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket
  @Binding var prompt: ConversationPrompt?
  let removed: () -> Void
  @State private var deleting: LocalTask?

  private func showing(_ which: ConversationPrompt) -> Binding<Bool> {
    Binding(
      get: { prompt == which },
      set: { shown in
        if !shown, prompt == which { prompt = nil }
      })
  }

  func body(content: Content) -> some View {
    content
      .onChange(of: prompt) { _, next in
        deleting = next == .deleteTask ? app.dashboard?.localTask(item.key) : nil
      }
      .choiceSheet(isPresented: showing(.rename), arrowEdge: .top) {
        InputSheet("Rename chat", text: item.summary, placeholder: "Title") { app.rename(item.key, to: $0) }
      }
      .confirmationDialog(RemovalWords.title(item), isPresented: showing(.remove), titleVisibility: .visible) {
        Button("Remove", role: .destructive) {
          app.remove(item.key)
          removed()
        }
      } message: {
        Text(RemovalWords.outcome)
      }
      .confirmationDialog(
        "Delete local task?", isPresented: showing(.deleteTask), titleVisibility: .visible, presenting: deleting
      ) { task in
        if app.dashboard?.localTask(task.id)?.revision == task.revision {
          Button("Delete local task", role: .destructive) {
            app.deleteLocalTask(task)
            removed()
          }
        }
      } message: { task in
        if app.dashboard?.localTask(task.id)?.revision == task.revision {
          Text("Remove “\(task.title)” from the list? Running work stops; the worktree is kept.")
        } else {
          Text("The task changed. Cancel and review it before deleting.")
        }
      }
      .sheet(isPresented: showing(.removeWithRuns)) { RemoveWithRunsSheet(item: item, removed: removed) }
      .choiceSheet(isPresented: showing(.snooze), arrowEdge: .top) {
        SnoozeTimePicker(key: item.key)
      }
  }
}

private struct SnoozeTimePicker: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let key: String
  @State private var until = SnoozePreset.all.first?.until() ?? .now

  #if os(macOS)
    var body: some View {
      PopoverPanel {
        PopoverHeading("Snooze until")

        DatePicker("Until", selection: $until, in: Date.now..., displayedComponents: [.date, .hourAndMinute])
          .datePickerStyle(.graphical)
          .labelsHidden()
          .frame(maxWidth: .infinity)

        HStack {
          Spacer()
          Button("Snooze", action: snooze)
            .buttonStyle(BoardButtonStyle(prominent: true))
            .keyboardShortcut(.defaultAction)
            .disabled(until <= .now)
        }
        .padding(Space.xxs)
        .padding(.top, Space.xs)
      }
    }
  #else
    var body: some View {
      NavigationStack {
        Form {
          DatePicker("Until", selection: $until, in: Date.now..., displayedComponents: [.date, .hourAndMinute])
            .datePickerStyle(.graphical)
        }
        .navigationTitle("Snooze until")
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
          ToolbarItem(placement: .barConfirm) {
            Button("Snooze", systemImage: "checkmark", action: snooze)
              .disabled(until <= .now)
          }
        }
      }
    }
  #endif

  private func snooze() {
    app.snooze(key, until: until)
    dismiss()
  }
}
