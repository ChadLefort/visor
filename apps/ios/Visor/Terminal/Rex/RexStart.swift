import VisorKit

struct RexTarget {
  let member: LinkMember?
  let hostID: String?
  let refresh: () async -> Void
}

enum RexStart {
  typealias Pane = (session: String, block: String)

  static func pane(
    hostID: String?, in session: String?, agent: (id: String, place: AgentPlace)? = nil
  ) -> (VisorClient) async throws -> Pane? {
    { client in
      guard let session else { return try await RexConnection.startSession(client, hostID: hostID, agent: agent) }

      return try await RexConnection.act(
        client, hostID: hostID, session: session, block: nil,
        agent.map { .newAgent(agent: $0.id, place: $0.place) } ?? .command(.newTab))
    }
  }
}

extension AppModel {
  @discardableResult
  func startTerminal(
    _ what: String, on member: LinkMember?, _ call: @escaping (VisorClient) async throws -> Route?
  ) -> Task<Void, Never> {
    perform(what) { shown in
      let client = if let member { try await self.linkedClient(member) } else { shown }

      guard let route = try await call(client) else { return }

      if let member { return self.openThere([.terminals, route], on: member) }

      if case .rexTerminal(_, _, let hostID) = route { await self.rexList(hostID).load(client) }

      self.path.append(route)
    }
  }

  func startRex(
    _ what: String, on member: LinkMember?, hostID: String?,
    _ call: @escaping (VisorClient) async throws -> RexStart.Pane?
  ) {
    startTerminal(what, on: member) { client in
      try await call(client).map { .rexTerminal(session: $0.session, block: $0.block, hostID: hostID) }
    }
  }
}
