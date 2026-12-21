extension VisorEvent.Links {
  public static func offer(todos: [OwnerTodo], chats: [LinkChat]) -> LinkOffer {
    LinkOffer(web: true, todos: OwnerTodo.linkable(todos, linked: []).map(LinkTodo.init), chats: chats)
  }

  public func choices(todos: [OwnerTodo], chats: [LinkChat]) -> [LinkChoice] {
    let linkedTodos = (todoIds ?? []).map { id in
      LinkChoice.todo(OwnerTodo.linked(todos, id).map(LinkTodo.init) ?? LinkTodo(id: id, title: id))
    }
    let linkedChats = (conversationKeys ?? []).map { key in
      LinkChoice.chat(chats.first { $0.key == key } ?? LinkChat(key: key))
    }

    return linkedTodos + linkedChats + (urls ?? []).map(LinkChoice.url)
  }

  public func rules(_ choices: [LinkChoice]) -> LinkRules {
    LinkRules(
      linked: Set(choices.map(\.id)),
      full: LinkRules.full([
        .todo: (todoIds ?? []).count, .chat: (conversationKeys ?? []).count, .url: (urls ?? []).count,
      ]))
  }

  public mutating func change(_ choice: LinkChoice, set: Bool, todos: [OwnerTodo]) {
    switch choice {
    case .todo(let todo):
      // A repeating todo is linked by any of its occurrences, so taking it off takes off every one.
      let series = { (id: String) in todos.first { $0.id == id }?.seriesID ?? id }
      let kept = (todoIds ?? []).filter { series($0) != series(todo.id) }

      todoIds = set ? kept + [todo.id] : kept
    case .chat(let chat): conversationKeys = TodoLinks.with(conversationKeys ?? [], chat.key, set: set)
    case .url(let url): urls = TodoLinks.with(urls ?? [], url, set: set)
    case .ticket, .pull, .project, .event: break
    }
  }
}
