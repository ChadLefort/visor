import VisorKit

struct RexTarget {
  let member: LinkMember
  let refresh: () async -> Void
}

enum RexDestination {
  case shown
  case workspace(RexWorkspace)
  case linked(RexTarget)

  var member: LinkMember? { if case .linked(let target) = self { target.member } else { nil } }

  var workspace: RexWorkspace? { if case .workspace(let workspace) = self { workspace } else { nil } }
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
  func onScreenVisor(_ member: LinkMember?) -> String? {
    guard let member else { return viewing?.url }

    return member.url == ownURL ? nil : member.url
  }

  func rexList(for member: LinkMember?) -> RexList { member.map(terminals.linkedRex.list(for:)) ?? terminals.rex }

  @discardableResult
  func startTerminal(
    _ what: String, on member: LinkMember?, _ call: @escaping (VisorClient) async throws -> Route?
  ) -> Task<Void, Never> {
    let navigation = navigation

    return perform(what) { _ in
      let client = try await self.paneClient(member)

      guard let route = try await call(client) else { return }

      guard case .rexTerminal = route else { return self.push(route, in: navigation) }

      await self.rexList(for: member).load(client)
      self.showRex(route, in: navigation)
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
