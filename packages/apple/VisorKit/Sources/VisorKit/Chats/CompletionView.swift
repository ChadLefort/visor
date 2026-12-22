import Foundation

// oxlint-disable-next-line visor/comments -- the wire shape is owned elsewhere
// `POST /api/conversations/seen` answers `CompletionViewResultSchema` in packages/shared/src/home/completion-views.ts.
public struct CompletionView: Decodable, Sendable, Hashable {
  public let key: String
  public let completion: String
  public let viewed: Bool
}

extension ChatsService {
  public static func markSeen(_ key: String, completion: String) -> Mutation<CompletionView> {
    Mutation {
      let view = try await $0.markSeen(key, completion: completion)

      guard view.viewed else { throw VisorError(status: 409, message: "A newer answer replaced the one shown.") }

      return view
    }
    .editing { store in
      let view = CompletionView(key: key, completion: completion, viewed: true)
      let item = store[dashboard].value?.conversation(key)

      store.update(dashboard) { $0 = $0.viewing(view) }
      store.update(NeedsService.needs) { $0 = $0.viewing(view, of: item) }
    }
  }
}

extension ChatsService {
  public static func markSeen(
    _ row: NeedRow, completion: String, on instance: @escaping @MainActor @Sendable () async throws -> VisorClient
  ) -> Mutation<CompletionView> {
    let key = row.linkedKey ?? row.id
    let cleared: @Sendable (Needs) -> Needs = { $0.clearing(row.id, completion: completion) }

    return Mutation { _ in try await markSeen(key, completion: completion).run(on: instance()) }
      .showing(NeedsService.needs, cleared)
      .settling { store, _ in store.update(NeedsService.needs) { $0 = cleared($0) } }
  }
}

extension Dashboard {
  func viewing(_ view: CompletionView) -> Dashboard {
    guard view.viewed, conversation(view.key) != nil else { return self }

    var next = self

    next.tickets = tickets.map { $0.viewing(view) }
    next.chats = chats?.map { $0.viewing(view) }

    return next
  }
}

extension Needs {
  fileprivate func clearing(_ id: String, completion: String) -> Needs {
    var next = self

    next.rows.removeAll { $0.id == id && $0.completion == completion }

    return next
  }

  func viewing(_ view: CompletionView, of item: Ticket?) -> Needs {
    guard view.viewed, let item, item.completion?.id == view.completion, !item.viewing(view).waitsOnOwner else {
      return self
    }

    var next = self

    next.rows.removeAll { $0.instance == nil && $0.conversation == view.key }

    return next
  }
}

extension Ticket {
  func viewing(_ view: CompletionView) -> Ticket {
    guard view.viewed, key == view.key, completion?.id == view.completion, unseenCompletion != nil else { return self }

    var next = self

    next.unseenCompletion = nil

    return next
  }

  // oxlint-disable-next-line visor/comments -- the rule's owner lives in TypeScript
  // Ports `waitsOnOwner` in packages/shared/src/chats/ticket.ts; completion-views.fixtures.json holds both to it.
  var waitsOnOwner: Bool {
    remoteWaiting != nil || runsWaiting?.isEmpty == false || unseenCompletion == true || question?.isEmpty == false
      || status == .approval || status == .blocked || (!isChat && status == .waiting)
  }
}
