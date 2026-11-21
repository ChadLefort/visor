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
    if let ticket = model.ticket {
      LinkPicker(offer: offer, client: model.client, rules: rules(ticket)) { choice, set in
        await change(choice, set: set, on: ticket)
      }
      .task(id: ticket.key) { await loadPlanning(ticket.key) }
    }
  }

  // A linked Visor's conversation keeps its todos and events there, which this phone doesn't list.
  private var own: Bool { model.instance == nil }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  private var offer: LinkOffer {
    own
      ? LinkOffer(work: true, events: true, todos: todos.filter { !$0.done }.map(LinkTodo.init))
      : LinkOffer(work: true)
  }

  private func rules(_ ticket: Ticket) -> LinkRules {
    let todoIDs = planning?.todos.map(\.id) ?? []
    let eventIDs = planning?.events.map(\.id) ?? []
    // A todo or event linked through another one, rather than naming this chat, can't come off here.
    let lockedTodos = todoIDs.filter { id in !(todos.first { $0.id == id }?.conversationKeys ?? []).contains(ticket.key)
    }
    let lockedEvents = events.filter { !($0.links?.conversationKeys ?? []).contains(ticket.key) }.map(\.id)

    return LinkRules(
      linked: Set(
        ticket.chatTickets.map { LinkChoice.id(.ticket, $0.key) } + ticket.pulls.map { LinkChoice.id(.pull, $0.url) }
          + todoIDs.map { LinkChoice.id(.todo, $0) } + eventIDs.map { LinkChoice.id(.event, $0) }),
      locked: Set(
        ticket.partPulls.map { LinkChoice.id(.pull, $0) } + lockedTodos.map { LinkChoice.id(.todo, $0) }
          + lockedEvents.map { LinkChoice.id(.event, $0) }))
  }

  private func loadPlanning(_ key: String) async {
    guard own, let client = model.client else { return }

    guard let read = try? await client.get("/api/planning/\(VisorClient.escape(key))", as: LinkedPlanning.self) else {
      return
    }

    planning = read

    var stored: [VisorEvent] = []

    for event in read.events {
      if let event = try? await client.get("/api/calendar/\(VisorClient.escape(event.id))", as: VisorEvent.self) {
        stored.append(event)
      }
    }

    events = stored
  }

  private func change(_ choice: LinkChoice, set: Bool, on ticket: Ticket) async -> Bool {
    guard let client = model.client else { return false }

    let what = set ? "Couldn't link \(choice.name)" : "Couldn't remove the link to \(choice.name)"
    let links = AppModel.path(ticket.key, "links")

    let done: Void? = await app.attempt(what) { _ in
      switch choice {
      case .ticket(let found):
        try await client.send(links, ChatLinkChange.ticket(key: found.key, summary: found.summary, set: set))
      case .pull(let found): try await client.send(links, ChatLinkChange.pull(url: found.url, set: set))
      case .todo(let found):
        guard let todo = todos.first(where: { $0.id == found.id }) else { throw LinkError.todoGone }

        try await client.send("/api/todos/\(todo.id)/edit", todo.linking(chat: ticket.key, set: set))
      case .event(let found):
        let path = "/api/calendar/\(VisorClient.escape(found.id))"
        let stored = try await client.get(path, as: JSONValue.self)

        guard let body = VisorEvent.relinked(stored, field: "conversationKeys", value: ticket.key, set: set) else {
          throw LinkError.eventGone
        }

        try await client.send(path + "/edit", body)
      case .chat, .project, .url: break
      }
    }

    if case .todo = choice { await loadPlanning(ticket.key) }

    if case .event = choice { await loadPlanning(ticket.key) }

    return done != nil
  }

}

private enum LinkError: LocalizedError {
  case todoGone, eventGone

  var errorDescription: String? {
    switch self {
    case .todoGone: "That todo is no longer listed."
    case .eventGone: "That event is no longer there."
    }
  }
}
