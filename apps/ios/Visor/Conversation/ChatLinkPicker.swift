import SwiftUI
import VisorKit

/// A conversation's link picker, as the web's `ChatLinkSheet`: its tickets and pull requests, and on
/// this phone's own Visor its open todos and events, each linked or taken off in place. A ticket or
/// pull request is kept on the chat, a todo or event on that todo or event.
struct ChatLinkPicker: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @State private var planning: LinkedPlanning?
  /// The linked events as stored, which say whether they name this chat themselves.
  @State private var events: [VisorEvent] = []

  var body: some View {
    LinkPicker(offer: offer, client: model.client, rules: rules) { choice, set in
      await change(choice, set: set)
    }
    .task(id: model.key) { await loadPlanning() }
  }

  // A linked Visor's conversation keeps its todos and events there, which this phone doesn't list.
  private var own: Bool { model.instance == nil }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  private var offer: LinkOffer {
    own ? .own(todos) : LinkOffer(work: true)
  }

  private var rules: LinkRules {
    let key = model.key
    let ticket = model.ticket
    let todoIDs = planning?.todos.map(\.id) ?? []
    let eventIDs = planning?.events.map(\.id) ?? []
    // A todo or event linked through another one, rather than naming this chat, can't come off here.
    let lockedTodos = todoIDs.filter { id in !(todos.first { $0.id == id }?.conversationKeys ?? []).contains(key)
    }
    let lockedEvents = eventIDs.filter { id in
      !(events.first { $0.id == id }?.links?.conversationKeys ?? []).contains(key)
    }

    return LinkRules(
      linked: Set(
        (ticket?.chatTickets ?? []).map { LinkChoice.id(.ticket, $0.key) }
          + (ticket?.pulls ?? []).map { LinkChoice.id(.pull, $0.url) }
          + todoIDs.map { LinkChoice.id(.todo, $0) } + eventIDs.map { LinkChoice.id(.event, $0) }),
      locked: Set(
        (ticket?.partPulls ?? []).map { LinkChoice.id(.pull, $0) } + lockedTodos.map { LinkChoice.id(.todo, $0) }
          + lockedEvents.map { LinkChoice.id(.event, $0) }))
  }

  private func loadPlanning() async {
    let key = model.key

    guard own, let client = model.client else { return }

    guard let read = try? await client.get("/api/planning/\(VisorClient.escape(key))", as: LinkedPlanning.self) else {
      return
    }

    let stored = await withTaskGroup(of: VisorEvent?.self) { group in
      for event in read.events {
        group.addTask { try? await client.get("/api/calendar/\(VisorClient.escape(event.id))", as: VisorEvent.self) }
      }

      var stored: [VisorEvent] = []

      for await event in group { if let event { stored.append(event) } }

      return stored
    }

    planning = read
    events = stored
  }

  private func change(_ choice: LinkChoice, set: Bool) async -> Bool {
    let key = model.key

    guard let client = model.client else { return false }

    let what = set ? "Couldn't link \(choice.name)" : "Couldn't remove the link to \(choice.name)"
    let done: Void? = await app.attempt(what, on: client) { client in
      switch choice {
      case .ticket(let found):
        try await client.link(key, .ticket(key: found.key, summary: found.summary, set: set))
      case .pull(let found): try await client.link(key, .pull(url: found.url, set: set))
      case .todo(let found):
        guard let todo = todos.first(where: { $0.id == found.id }) else { throw LinkError.todoGone }

        try await client.edit(todo, todo.linking(chat: key, set: set))
      case .event(let found):
        try await client.relink(found.id, field: "conversationKeys", value: key, set: set)
      case .chat, .project, .url: break
      }
    }

    switch choice {
    case .todo, .event: await loadPlanning()
    case .ticket, .pull, .chat, .project, .url: break
    }

    return done != nil
  }

}

private enum LinkError: LocalizedError {
  case todoGone

  var errorDescription: String? { "That todo is no longer listed." }
}
