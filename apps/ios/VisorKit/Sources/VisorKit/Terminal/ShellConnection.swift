import Foundation

/// A login shell Visor runs on its own machine, in a conversation's folder or the home folder,
/// through the routes the web app's terminal panel uses: \`/api/terminals/:id\`.
public struct ShellConnection: Sendable {
  /// What the shell's stream says.
  public enum Output: Sendable, Equatable {
    /// What the shell printed. Each connection's first one is the shell's recent output again.
    case data(String)
    /// The shell ended, or there was none to follow.
    case exit
  }

  public let client: VisorClient
  /// A conversation's key, or \`home\`.
  public let id: String

  public init(client: VisorClient, id: String) {
    self.client = client
    self.id = id
  }

  private func path(_ action: String) -> String {
    "/api/terminals/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(["-", "_", "."])) ?? id)/\(action)"
  }

  /// Starts the shell, or finds the one already running, and gives the folder it runs in.
  public func open(columns: Int, rows: Int) async throws -> String {
    nonisolated struct Opened: Decodable { let folder: String }

    return try await client.post(path("open"), ShellSize(columns: columns, rows: rows), as: Opened.self).folder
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

  /// Reads one event of the stream: \`data\` carries the text as a JSON string.
  static func output(from event: ServerSentEvent) -> Output? {
    switch event.event {
    case "data": (try? JSONDecoder().decode(String.self, from: Data(event.data.utf8))).map(Output.data)
    case "exit": .exit
    default: nil
    }
  }

  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  public func resize(columns: Int, rows: Int) async throws {
    try await client.send(path("resize"), ShellSize(columns: columns, rows: rows))
  }

  /// Hangs up the shell.
  public func close() async throws {
    try await client.send(path("close"))
  }
}

/// A shell's size in cells, kept within what the server takes.
struct ShellSize: Encodable, Equatable {
  let cols: Int
  let rows: Int

  init(columns: Int, rows: Int) {
    cols = min(max(columns, 2), 1000)
    self.rows = min(max(rows, 2), 500)
  }
}

/// Sends what's typed in order, one request at a time; what's typed meanwhile goes in the next one.
public actor InputQueue {
  private let send: @Sendable (String) async throws -> Void
  private let failed: @Sendable (any Error) -> Void
  private var pending = ""
  private var draining: Task<Void, Never>?

  public init(
    send: @escaping @Sendable (String) async throws -> Void, failed: @escaping @Sendable (any Error) -> Void = { _ in }
  ) {
    self.send = send
    self.failed = failed
  }

  public func type(_ text: String) {
    guard !text.isEmpty else { return }

    pending += text

    if draining == nil { draining = Task { await drain() } }
  }

  /// Waits until everything typed so far has been sent.
  public func flushed() async { await draining?.value }

  private func drain() async {
    while !pending.isEmpty {
      let batch = pending

      pending = ""

      do {
        try await send(batch)
      } catch {
        failed(error)
      }
    }

    draining = nil
  }
}
