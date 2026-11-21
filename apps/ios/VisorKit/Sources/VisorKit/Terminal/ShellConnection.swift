import Foundation

/// A login shell Visor runs on its own machine, in a conversation's folder or the home folder,
/// through the routes the web app's terminal panel uses: `/api/terminals/:id`.
public struct ShellConnection: Sendable {
  /// What the shell's stream says.
  public enum Output: Sendable, Equatable {
    /// What the shell printed. Each connection's first one is the shell's recent output again.
    case data(String)
    /// The shell ended, or there was none to follow.
    case exit
  }

  public let client: VisorClient
  /// A conversation's key, or `home`.
  public let id: String

  public init(client: VisorClient, id: String) {
    self.client = client
    self.id = id
  }

  private func path(_ action: String) -> String {
    "/api/terminals/\(VisorClient.escape(id))/\(action)"
  }

  /// Starts the shell, or finds the one already running, and gives the folder it runs in.
  public func open(columns: Int, rows: Int) async throws -> String {
    nonisolated struct Opened: Decodable { let folder: String }

    return try await client.post(path("open"), TerminalSize(columns: columns, rows: rows), as: Opened.self).folder
  }

  public func output() -> AsyncThrowingStream<Output, any Error> {
    let events = client.events(path("events"))

    return AsyncThrowingStream { continuation in
      let task = Task {
        do {
          for try await event in events {
            guard let output = Self.output(from: event) else { continue }

            continuation.yield(output)

            if output == .exit { break }
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }

      continuation.onTermination = { _ in task.cancel() }
    }
  }

  /// Reads one event of the stream: `data` carries the text as a JSON string.
  static func output(from event: ServerSentEvent) -> Output? {
    switch event.kind {
    case .data: (try? JSONDecoder().decode(String.self, from: Data(event.data.utf8))).map(Output.data)
    case .exit: .exit
    default: nil
    }
  }

  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  public func resize(columns: Int, rows: Int) async throws {
    try await client.send(path("resize"), TerminalSize(columns: columns, rows: rows))
  }

  /// Hangs up the shell.
  public func close() async throws {
    try await client.send(path("close"))
  }
}

/// A terminal's size in cells, kept within what the server takes.
struct TerminalSize: Encodable, Equatable {
  let cols: Int
  let rows: Int

  init(columns: Int, rows: Int) {
    cols = TerminalContract.clamp(columns, "cols")
    self.rows = TerminalContract.clamp(rows, "rows")
  }
}
