import Foundation

/// A login shell Visor runs on its own machine, in a conversation's folder or the home folder,
/// through the routes the web app's terminal panel uses: `/api/terminals/:id`.
public struct ShellConnection: TerminalTransport {
  public let client: VisorClient
  /// A conversation's key, or `home`.
  public let id: String

  public init(client: VisorClient, id: String) {
    self.client = client
    self.id = id
  }

  public var mirrored: Bool { false }

  private func path(_ action: String) -> String {
    "/api/terminals/\(VisorClient.escape(id))/\(action)"
  }

  /// Starts the shell, or finds the one already running, then reads it from its recent output on.
  public func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error> {
    nonisolated struct Opened: Decodable { let folder: String }

    let folder = try await client.post(path("open"), size, as: Opened.self).folder

    return client.terminalOutput(path("events"), first: .opened(folder: folder), read: Self.output(from:opening:))
  }

  /// Reads one event of the stream: `data` carries the text as a JSON string, and a connection's
  /// first is the shell's recent output again.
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

  public func keys(_ steps: [TerminalChatKeyStep]) async throws {
    try await client.send(path("keys"), TerminalKeySteps(steps: steps))
  }

  public func resize(_ size: TerminalSize) async throws {
    try await client.send(path("resize"), size)
  }

  public func close() async throws {
    try await client.send(path("close"))
  }
}
