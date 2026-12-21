import SwiftUI
import VisorKit

extension View {
  func conversationMenu(_ item: Ticket, swipes: ConversationList? = nil, steps: [RowStep] = []) -> some View {
    modifier(ConversationMenu(item: item, swipes: swipes, steps: steps))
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

}

private struct ConversationMenu: ViewModifier {
  @Environment(\.conversationPromptHost) private var promptHost
  let item: Ticket
  let swipes: ConversationList?
  let steps: [RowStep]

  func body(content: Content) -> some View {
    if let promptHost {
      content.modifier(
        ConversationMenuBody(item: item, swipes: swipes, steps: steps) { promptHost.ask($0, for: item) }
      )
      .conversationPromptAnchor(item)
    } else {
      content.modifier(LocalConversationMenu(item: item, swipes: swipes, steps: steps))
    }
  }
}

private struct LocalConversationMenu: ViewModifier {
  let item: Ticket
  let swipes: ConversationList?
  let steps: [RowStep]
  @State private var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    content
      .modifier(ConversationMenuBody(item: item, swipes: swipes, steps: steps) { prompt = $0 })
      .conversationPrompts(item, prompt: $prompt)
  }
}

private struct ConversationMenuBody: ViewModifier {
  let item: Ticket
  let swipes: ConversationList?
  let steps: [RowStep]
  let ask: (ConversationPrompt) -> Void

  func body(content: Content) -> some View {
    Group {
      if let swipes {
        content.modifier(ConversationSwipeMenu(item: item, swipes: swipes, ask: ask))
      } else {
        content
      }
    }
    .accessibilityActions {
      ForEach(steps) { Button($0.label, action: $0.run) }
    }
    .pressMenu {
      ConversationActionItems(item: item, steps: steps, ask: ask)
    } preview: {
      ConversationGlance(item: item)
    }
  }
}

private struct ConversationSwipeMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let item: Ticket
  let swipes: ConversationList
  let ask: (ConversationPrompt) -> Void
  @State private var choosing: ConversationAction?

  func body(content: Content) -> some View {
    let actions = app.actions(for: item).flatMap { $0 }
    let leading = swipes.leading.compactMap { id in actions.first { $0.id == id } }
    let trailing = swipes.trailing.compactMap { id in actions.first { $0.id == id } }

    content
      .iconSwipeActions(edge: .leading, allowsFullSwipe: leading.first?.runsAtOnce ?? false) {
        ConversationSwipeButtons(actions: leading, ask: ask, choose: { choosing = $0 })
      }
      .iconSwipeActions(edge: .trailing, allowsFullSwipe: trailing.first?.runsAtOnce ?? false) {
        ConversationSwipeButtons(actions: trailing, ask: ask, choose: { choosing = $0 })
      }
      .confirmationDialog(
        choosing?.label ?? "", isPresented: Binding(get: { choosing != nil }, set: { if !$0 { choosing = nil } }),
        titleVisibility: .visible, presenting: choosing
      ) { action in
        if case .choose(_, let choices) = action.perform {
          ForEach(choices) { ConversationActionButton(action: $0, ask: ask) }
        }
      } message: { action in
        if case .choose(let note?, _) = action.perform { Text(note) }
      }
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

struct ConversationActionItems: View {
  @Environment(AppModel.self) private var app
  let item: Ticket
  var steps: [RowStep] = []
  let ask: (ConversationPrompt) -> Void

  var body: some View {
    ForEach(Array(app.actions(for: item).enumerated()), id: \.offset) { index, section in
      Section {
        ForEach(section) { ConversationActionButton(action: $0, ask: ask) }
      }

      if index == 0 && !steps.isEmpty {
        Section {
          ForEach(steps) { Button($0.label, systemImage: $0.symbol, action: $0.run) }
        }
      }
    }
  }
}

// oxlint-disable-next-line visor/comments
// A swipe draws a destructive button in the system red over its tint, and a menu in a swipe never opens, so these
// buttons take no role and their choices open a dialog.
private struct ConversationSwipeButtons: View {
  let actions: [ConversationAction]
  let ask: (ConversationPrompt) -> Void
  let choose: (ConversationAction) -> Void

  var body: some View {
    ForEach(actions) { action in
      Button {
        switch action.perform {
        case .run(let run): run()
        case .ask(let asked): ask(asked)
        case .choose: choose(action)
        }
      } label: {
        ConversationActionLabel(action: action)
      }
      .swipe(kind(action.id))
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
        ConversationActionLabel(action: action)
      }
    }
  }

  private func choose(_ choices: [ConversationAction]) -> some View {
    ForEach(choices) { ConversationActionButton(action: $0, ask: ask) }
  }

  private func button(_ run: @escaping () -> Void) -> some View {
    Button(role: action.destructive ? .destructive : nil, action: run) { ConversationActionLabel(action: action) }
  }
}

private struct ConversationActionLabel: View {
  let action: ConversationAction

  var body: some View {
    if let symbol = action.symbol {
      Label(action.label, systemImage: symbol)
    } else {
      Text(action.label)
    }
  }
}

struct ConversationGlance: View {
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
  }
}
