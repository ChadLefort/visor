import SwiftUI
import VisorKit

extension View {
  func conversationMenu(_ item: Ticket, swipes: ConversationList? = nil) -> some View {
    modifier(ConversationMenu(item: item, swipes: swipes))
  }
}

enum ConversationList {
  case chats, work, archived

  private typealias Ids = ConversationAction.Ids

  var bulk: [[String]] {
    switch self {
    case .chats: [[Ids.pin], [Ids.snooze, Ids.unsnooze], [Ids.archive]]
    case .work: [[Ids.pin], [Ids.snooze, Ids.unsnooze], [Ids.done], [Ids.archive]]
    case .archived: [[Ids.archive]]
    }
  }

  fileprivate var leading: [String] {
    switch self {
    case .chats: [Ids.pin, Ids.snooze, Ids.unsnooze]
    case .work: [Ids.pin, Ids.snooze, Ids.unsnooze, Ids.done]
    case .archived: [Ids.archive]
    }
  }

  fileprivate var trailing: [String] {
    switch self {
    case .chats: [Ids.remove, Ids.deleteTask, Ids.archive]
    case .work: [Ids.archive]
    case .archived: [Ids.remove, Ids.deleteTask]
    }
  }

  fileprivate var more: Bool { self != .archived }
}

private struct ConversationMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let swipes: ConversationList?
  @State private var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    Group {
      if let swipes {
        let actions = app.actions(for: item).flatMap { $0 }
        let leading = swipes.leading.compactMap { id in actions.first { $0.id == id } }
        let trailing = swipes.trailing.compactMap { id in actions.first { $0.id == id } }

        content
          .iconSwipeActions(edge: .leading, allowsFullSwipe: leading.first?.runsAtOnce ?? false) {
            ConversationSwipeButtons(actions: leading) { prompt = $0 }
          }
          .iconSwipeActions(edge: .trailing, allowsFullSwipe: trailing.first?.runsAtOnce ?? false) {
            ConversationSwipeButtons(actions: trailing) { prompt = $0 }

            if swipes.more {
              Menu {
                ConversationActionItems(item: item) { prompt = $0 }
              } label: {
                Label("More", systemImage: "ellipsis.circle")
              }
              .swipe(.other)
            }
          }
      } else {
        content
      }
    }
    .contextMenu {
      ConversationActionItems(item: item) { prompt = $0 }
    } preview: {
      ConversationPreview(item: item)
    }
    .conversationPrompts(item, prompt: $prompt)
  }
}

struct ConversationActionsMenu: View {
  @Environment(\.dismiss) private var dismiss
  let item: Ticket
  @Binding var prompt: ConversationPrompt?

  var body: some View {
    Menu("Actions", systemImage: "ellipsis") {
      ConversationActionItems(item: item) { prompt = $0 }
    }
    .conversationPrompts(item, prompt: $prompt, removed: { dismiss() })
  }
}

private struct ConversationActionItems: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let ask: (ConversationPrompt) -> Void

  var body: some View {
    ForEach(Array(app.actions(for: item).enumerated()), id: \.offset) { _, section in
      Section {
        ForEach(section) { ConversationActionButton(action: $0, ask: ask) }
      }
    }
  }
}

private struct ConversationSwipeButtons: View {
  let actions: [ConversationAction]
  let ask: (ConversationPrompt) -> Void

  var body: some View {
    ForEach(actions) { action in
      ConversationActionButton(action: action, ask: ask).swipe(kind(action.id))
    }
  }

  private func kind(_ id: String) -> SwipeKind {
    switch id {
    case ConversationAction.Ids.pin: .pin
    case ConversationAction.Ids.snooze, ConversationAction.Ids.unsnooze: .snooze
    case ConversationAction.Ids.done: .done
    case ConversationAction.Ids.archive: .archive
    case ConversationAction.Ids.remove, ConversationAction.Ids.deleteTask: .destroy
    default: .other
    }
  }
}

private struct ConversationActionButton: View {
  let action: ConversationAction
  let ask: (ConversationPrompt) -> Void

  var body: some View {
    switch action.perform {
    case .run(let run): button(run)
    case .ask(let asked): button { ask(asked) }
    case .choose(let note, let choices):
      Menu {
        if let note {
          Section(note) { choose(choices) }
        } else {
          choose(choices)
        }
      } label: {
        label
      }
    }
  }

  private func choose(_ choices: [ConversationAction]) -> some View {
    ForEach(choices) { ConversationActionButton(action: $0, ask: ask) }
  }

  private func button(_ run: @escaping () -> Void) -> some View {
    Button(role: action.destructive ? .destructive : nil, action: run) { label }
  }

  @ViewBuilder private var label: some View {
    if let symbol = action.symbol {
      Label(action.label, systemImage: symbol)
    } else {
      Text(action.label)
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
