import VisorKit

struct RexTarget {
  let member: LinkMember
  let refresh: () async -> Void
}

enum RexStart {
  typealias Pane = (session: String, block: String)

  static func pane(
    in session: String?, agent: (id: String, place: AgentPlace)? = nil
  ) -> (VisorClient) async throws -> Pane? {
    { client in
      guard let session else { return try await RexConnection.startSession(client, agent: agent) }

      return try await RexConnection.act(
        client, session: session, block: nil,
        agent.map { .newAgent(agent: $0.id, place: $0.place) } ?? .command(.newTab))
    }
  }
}

extension AppModel {
  func paneVisor(_ instance: LinkMember) -> LinkMember? {
    viewing?.url == instance.url || (viewing == nil && instance.url == group.link?.selfURL) ? nil : instance
  }

  func paneClient(_ member: LinkMember?) async throws -> VisorClient {
    guard let member else {
      guard let client else { throw NotSignedIn() }

      return client
    }

    do {
      return try await linkedClient(member)
    } catch {
      if (error as? VisorError)?.signedOut == true { forgetLinked(member) }

      throw error
    }
  }

  func onScreenVisor(_ member: LinkMember?) -> String? {
    guard let member else { return viewing?.url }

    return member.url == ownURL ? nil : member.url
  }

  func rexList(for member: LinkMember?) -> RexList { member.map(linkedRex.list(for:)) ?? rex }

  func wakeTerminals() async {
    for list in [rex] + linkedRex.all { await list.wake() }
  }

  @discardableResult
  func startTerminal(
    _ what: String, on member: LinkMember?, _ call: @escaping (VisorClient) async throws -> Route?
  ) -> Task<Void, Never> {
    perform(what) { _ in
      let client = try await self.paneClient(member)

      guard let route = try await call(client) else { return }

      guard case .rexTerminal = route else { return self.path.append(route) }

      await self.rexList(for: member).load(client)
      self.showRex(route)
    }
  }

  func startRex(
    _ what: String, on member: LinkMember?,
    _ call: @escaping (VisorClient) async throws -> RexStart.Pane?
  ) {
    startTerminal(what, on: member) { client in
      try await call(client).map { .rexTerminal(session: $0.session, block: $0.block, on: member) }
    }
  }
}
