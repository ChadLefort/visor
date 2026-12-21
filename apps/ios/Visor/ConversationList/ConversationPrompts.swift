import SwiftUI
import VisorKit

enum ConversationPrompt: String, Identifiable, CaseIterable {
  case rename, remove, removeWithRuns, deleteTask, snooze

  var id: String { rawValue }

  var anchored: Bool { self == .rename || self == .snooze }
}

@Observable @MainActor
final class ConversationPromptHost {
  var item: Ticket?
  var prompt: ConversationPrompt?

  func ask(_ prompt: ConversationPrompt, for item: Ticket) {
    self.item = item
    self.prompt = prompt
  }
}

extension EnvironmentValues {
  @Entry var conversationPromptHost: ConversationPromptHost?
}

extension View {
  func conversationPromptHost(removed: @escaping () -> Void = {}) -> some View {
    modifier(ConversationPromptHostView(removed: removed))
  }

  func conversationPromptHost(_ host: ConversationPromptHost, removed: @escaping () -> Void = {}) -> some View {
    environment(\.conversationPromptHost, host)
      .background { ConversationPromptPresenter(host: host, removed: removed) }
  }

  func conversationPrompts(
    _ item: Ticket, prompt: Binding<ConversationPrompt?>, removed: @escaping () -> Void = {}
  ) -> some View {
    modifier(ConversationPrompts(item: item, prompt: prompt, removed: removed))
      .modifier(AnchoredConversationPrompts(item: item, prompt: prompt))
  }

  // oxlint-disable-next-line visor/comments -- a popover points at the view it is attached to
  /// A row the shared host can ask about: rename and snooze open as popovers on this row, attached only while the host
  /// holds its item, so idle rows carry no presentation.
  func conversationPromptAnchor(_ item: Ticket) -> some View {
    modifier(ConversationPromptAnchor(item: item))
  }
}

private struct ConversationPromptAnchor: ViewModifier {
  @Environment(\.conversationPromptHost) private var host
  let item: Ticket

  func body(content: Content) -> some View {
    let anchored = content.background {
      if let host, host.item?.key == item.key, host.prompt?.anchored == true {
        AnchoredPromptPresenter(host: host)
      }
    }

    #if os(macOS) && DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot scripts
      // For screenshots, `-VisorShow "prompt rename <key>"` (or snooze) asks about that row as its menu would.
      if let prompt = Self.captured, DemoMode.panel == "prompt \(prompt.rawValue) \(item.key)" {
        anchored.showsForCapture("prompt \(prompt.rawValue) \(item.key)") { host?.ask(prompt, for: item) }
      } else {
        anchored
      }
    #else
      anchored
    #endif
  }

  #if os(macOS) && DEBUG
    private static let captured = DemoMode.panel.flatMap { name in
      ConversationPrompt.allCases.first { name.hasPrefix("prompt \($0.rawValue) ") }
    }
  #endif
}

private struct AnchoredPromptPresenter: View {
  @Bindable var host: ConversationPromptHost

  var body: some View {
    Color.clear
      .allowsHitTesting(false)
      .modifier(AnchoredConversationPrompts(item: host.item, prompt: $host.prompt))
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

private struct ConversationPromptHostView: ViewModifier {
  let removed: () -> Void
  @State private var host = ConversationPromptHost()

  func body(content: Content) -> some View {
    content.conversationPromptHost(host, removed: removed)
  }
}

private struct ConversationPromptPresenter: View {
  @Bindable var host: ConversationPromptHost
  let removed: () -> Void

  var body: some View {
    Color.clear
      .allowsHitTesting(false)
      .modifier(ConversationPrompts(item: host.item, prompt: $host.prompt, removed: removed))
  }
}

private struct ConversationPrompts: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket?
  @Binding var prompt: ConversationPrompt?
  let removed: () -> Void
  @State private var deleting: LocalTask?

  private func showing(_ which: ConversationPrompt) -> Binding<Bool> {
    Binding(
      get: { item != nil && prompt == which },
      set: { shown in
        if !shown, prompt == which { prompt = nil }
      })
  }

  func body(content: Content) -> some View {
    content
      .onChange(of: prompt) { _, next in
        deleting = next == .deleteTask ? item.flatMap { app.dashboard?.localTask($0.key) } : nil
      }
      .confirmationDialog(
        item.map(RemovalWords.title) ?? "", isPresented: showing(.remove), titleVisibility: .visible
      ) {
        if let item {
          Button("Remove", role: .destructive) {
            app.remove(item.key)
            removed()
          }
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
      .sheet(isPresented: showing(.removeWithRuns)) {
        if let item { RemoveWithRunsSheet(item: item, removed: removed) }
      }
  }
}

private struct AnchoredConversationPrompts: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket?
  @Binding var prompt: ConversationPrompt?

  private func showing(_ which: ConversationPrompt) -> Binding<Bool> {
    Binding(
      get: { item != nil && prompt == which },
      set: { shown in
        if !shown, prompt == which { prompt = nil }
      })
  }

  func body(content: Content) -> some View {
    content
      .choiceSheet(isPresented: showing(.rename), arrowEdge: .top) {
        if let item {
          InputSheet("Rename chat", text: item.summary, placeholder: "Title") { app.rename(item.key, to: $0) }
        }
      }
      .choiceSheet(isPresented: showing(.snooze), arrowEdge: .top) {
        if let item { SnoozeTimePicker(key: item.key) }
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
