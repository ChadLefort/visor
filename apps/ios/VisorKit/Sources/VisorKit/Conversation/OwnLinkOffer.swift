extension LinkOffer {
  /// What a chat on this phone's own Visor can link: work, events and the owner's open todos.
  public static func own(_ todos: [OwnerTodo]) -> LinkOffer {
    LinkOffer(work: true, events: true, todos: todos.filter { !$0.done }.map(LinkTodo.init))
  }
}
