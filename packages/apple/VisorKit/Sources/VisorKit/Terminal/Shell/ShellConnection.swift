import Foundation

public struct ShellConnection: TerminalTransport {
  public let client: VisorClient
  public let id: String

  public init(client: VisorClient, id: String) {
    self.client = client
    self.id = id
  }

  public var mirrored: Bool { false }

  private func path(_ action: String) -> String {
    "/api/terminals/\(VisorClient.escape(id))/\(action)"
  }

  public func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error> {
    nonisolated struct Opened: Decodable { let folder: String }

    let directory = try await client.post(path("open"), size, as: Opened.self).folder

    return client.terminalOutput(path("events"), first: .opened(directory: directory), read: Self.output(from:opening:))
  }

  static func output(from event: ServerSentEvent, opening: Bool) -> TerminalOutput? {
    switch event.kind {
    case .data:
      (try? JSONDecoder().decode(String.self, from: Data(event.data.utf8))).map {
        opening ? .replay(Data($0.utf8)) : .data(Data($0.utf8))
      }
    case .foreground:
      (try? JSONDecoder().decode(TerminalForeground.self, from: Data(event.data.utf8))).map(TerminalOutput.foreground)
    case .exit: .exit
    default: nil
    }
  }

  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  public func keys(_ steps: [TerminalChatKeyStep], message: TerminalChatSent?) async throws {
    try await client.send(path("keys"), TerminalKeySteps(steps: steps, message: message))
  }

  public func sendNow() async throws {
    try await client.send(path("chat/send-now"))
  }

  public func resize(_ size: TerminalSize) async throws {
    try await client.send(path("resize"), size)
  }

  public func close() async throws {
    try await client.send(path("close"))
  }
}

public struct PaneShell: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let folder: String
  public let program: String
  public let busy: Bool
  public let attached: Bool
}

public enum PaneShellPlace: Encodable, Sendable, Hashable {
  case home
  case folder(String)
  case conversation(String)
  case here(from: String)
  case vm(String)

  private enum CodingKeys: String, CodingKey { case kind, path, key, from, folder }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .home: try container.encode("home", forKey: .kind)
    case .folder(let path):
      try container.encode("folder", forKey: .kind)
      try container.encode(path, forKey: .path)
    case .conversation(let key):
      try container.encode("conversation", forKey: .kind)
      try container.encode(key, forKey: .key)
    case .here(let from):
      try container.encode("here", forKey: .kind)
      try container.encode(from, forKey: .from)
    case .vm(let folder):
      try container.encode("vm", forKey: .kind)
      try container.encode(folder, forKey: .folder)
    }
  }
}

extension PaneShellPlace {
  public var vmFolder: String? {
    switch self {
    case .vm(let folder): folder
    case .folder(let path) where path.hasPrefix(Contract.shared.vms.filesIn): RunsIn.shown(path)
    default: nil
    }
  }
}

extension Ticket {
  public var shellInVm: PaneShellPlace? {
    if worksInVm, let workspace { return .folder(workspace) }

    return runsInVm ? .conversation(key) : nil
  }

  public var shellPlace: PaneShellPlace { shellInVm ?? checkout.map(PaneShellPlace.folder) ?? .home }
}

extension ShellConnection {
  public static func startPaneShell(
    _ client: VisorClient, in place: PaneShellPlace, host: UUID, agent: Bool = false
  ) async throws -> String {
    nonisolated struct Request: Encodable {
      let place: PaneShellPlace
      let host: String
      let agent: Bool
    }
    nonisolated struct Started: Decodable { let id: String }

    let request = Request(place: place, host: host.uuidString.lowercased(), agent: agent)

    return try await client.post(PaneHostRules.shared.shells, request, as: Started.self).id
  }

  public static func paneShells(_ client: VisorClient, host: UUID) async throws -> [PaneShell] {
    nonisolated struct Listed: Decodable { let shells: [PaneShell] }

    let path = VisorClient.path(PaneHostRules.shared.shells, ["host": host.uuidString.lowercased()])

    return try await client.get(path, as: Listed.self).shells
  }
}
