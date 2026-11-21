import Foundation

/// The Rex sessions on Visor's own machine, from `GET /api/rex/sessions`.
public struct RexSessions: Decodable, Sendable, Equatable {
  public struct Session: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let terminals: [Terminal]
  }

  public struct Terminal: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    /// In a window, rather than detached and running out of sight.
    public let placed: Bool
  }

  /// Whether a Rex server answered at all.
  public let available: Bool
  public let sessions: [Session]
}

/// A terminal in a Rex session, through the Visor backend that runs beside it.
public struct RexConnection: Sendable {
  /// What a Rex terminal's stream says.
  public enum Output: Sendable, Equatable {
    /// The whole terminal as it is, in libghostty-vt's snapshot format. It comes first.
    case snapshot(Data)
    /// What the program printed since.
    case data(Data)
    /// The terminal's size on the Mac changed.
    case resize(columns: Int, rows: Int)
    /// The program exited or the terminal closed.
    case exit
  }

  public let client: VisorClient
  public let session: String
  public let block: String

  public init(client: VisorClient, session: String, block: String) {
    self.client = client
    self.session = session
    self.block = block
  }

  public static func sessions(_ client: VisorClient) async throws -> RexSessions {
    try await client.get("/api/rex/sessions")
  }

  private func path(_ action: String) -> String { "/api/rex/blocks/\(session)/\(block)/\(action)" }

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

  static func output(from event: ServerSentEvent) -> Output? {
    nonisolated struct Size: Decodable {
      let cols: Int
      let rows: Int
    }

    switch event.event {
    case "snapshot": return Data(base64Encoded: event.data).map(Output.snapshot)
    case "data": return Data(base64Encoded: event.data).map(Output.data)
    case "resize":
      return (try? JSONDecoder().decode(Size.self, from: Data(event.data.utf8))).map {
        .resize(columns: $0.cols, rows: $0.rows)
      }
    case "exit": return .exit
    default: return nil
    }
  }

  /// Types into the terminal on the Mac.
  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }
}
