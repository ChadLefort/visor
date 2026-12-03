import SwiftUI
import VisorKit

extension View {
  func conversationMenu(_ item: Ticket, swipes: ConversationSwipes? = nil) -> some View {
    modifier(ConversationMenu(item: item, swipes: swipes))
  }
}

enum ConversationSwipes {
  case chats, work, archived

  fileprivate var leading: [String] {
    switch self {
    case .chats: ["pin", "snooze", "unsnooze"]
    case .work: ["pin", "snooze", "unsnooze", "done"]
    case .archived: ["archive"]
    }
  }

  fileprivate var trailing: [String] {
    switch self {
    case .chats: ["remove", "delete-task", "archive"]
    case .work: ["archive"]
    case .archived: ["remove", "delete-task"]
    }
  }

  fileprivate var more: Bool { self != .archived }
}

private struct ConversationMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let swipes: ConversationSwipes?
  @State private var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    Group {
      if let swipes {
        let actions = app.actions(for: item).flatMap { $0 }
        let leading = swipes.leading.compactMap { id in actions.first { $0.id == id } }
        let trailing = swipes.trailing.compactMap { id in actions.first { $0.id == id } }

        content
          .swipeActions(edge: .leading, allowsFullSwipe: leading.first?.runsAtOnce ?? false) {
            ConversationSwipeButtons(actions: leading) { prompt = $0 }
          }
          .swipeActions(edge: .trailing, allowsFullSwipe: trailing.first?.runsAtOnce ?? false) {
            ConversationSwipeButtons(actions: trailing) { prompt = $0 }

            if swipes.more {
              Menu {
                ConversationActionItems(item: item) { prompt = $0 }
              } label: {
                Label("More", systemImage: "ellipsis.circle")
              }
              .tint(Palette.dim)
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
      ConversationActionButton(action: action, ask: ask, swiped: true).tint(tint(action.id))
    }
  }

  private func tint(_ id: String) -> Color {
    switch id {
    case "pin": Palette.yellow
    case "done": Palette.green
    case "archive": Palette.blue
    case "remove", "delete-task": Palette.red
    default: Palette.active
    }
  }
}

private struct ConversationActionButton: View {
  let action: ConversationAction
  let ask: (ConversationPrompt) -> Void
  var swiped = false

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
    ForEach(choices) { ConversationActionButton(action: $0, ask: ask, swiped: swiped) }
  }

  // oxlint-disable-next-line visor/comments
  // A destructive swipe button slides the row out before its confirmation shows.
  private func button(_ run: @escaping () -> Void) -> some View {
    Button(role: action.destructive && !swiped ? .destructive : nil, action: run) { label }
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
