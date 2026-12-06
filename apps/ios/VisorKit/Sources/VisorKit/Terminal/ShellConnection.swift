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
