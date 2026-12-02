import SwiftUI
import VisorKit

extension View {
  func conversationMenu(_ item: Ticket, swipes: Bool = false) -> some View {
    modifier(ConversationMenu(item: item, swipes: swipes))
  }
}

private struct ConversationMenu: ViewModifier {
  let item: Ticket
  let swipes: Bool
  @State private var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    Group {
      if swipes {
        content.swipeActions { ConversationSwipes(item: item, prompt: $prompt) }
      } else {
        content
      }
    }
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
  @Binding var prompt: ConversationPrompt?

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
    ForEach(Array(app.actions(for: item).enumerated()), id: \.offset) { _, section in
      Section {
        ForEach(section) { ConversationActionButton(action: $0, prompt: $prompt) }
      }
    }
  }
}

private struct ConversationSwipes: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  @Binding var prompt: ConversationPrompt?

  var body: some View {
    Button("Archive", systemImage: "archivebox") { app.archive(item.key) }
      .tint(Palette.blue)

    ConversationActionButton(action: app.snoozeAction(item.key), prompt: $prompt)
      .tint(Palette.active)
  }
}

private struct ConversationActionButton: View {
  let action: ConversationAction
  @Binding var prompt: ConversationPrompt?

  var body: some View {
    switch action.perform {
    case .run(let run): button(run)
    case .ask(let asked): button { prompt = asked }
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
    ForEach(choices) { ConversationActionButton(action: $0, prompt: $prompt) }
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
