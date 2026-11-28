import Foundation

/// What a terminal's connection says. Each connection starts with the whole screen, a replay or a
/// snapshot, and then what the program prints.
public enum TerminalOutput: Sendable, Equatable {
  /// A Visor shell opened, in this folder.
  case opened(folder: String)
  /// A Visor shell's recent output, which a new connection draws again from a blank screen.
  case replay(Data)
  /// The whole terminal in libghostty-vt's snapshot format, as a Rex pane's connection starts.
  case snapshot(Data)
  case data(Data)
  /// The terminal's size on the Mac changed.
  case resize(columns: Int, rows: Int)
  /// The program exited or the terminal closed.
  case exit

  var fromStream: Bool {
    if case .opened = self { return false }

    return true
  }
}

/// A way to a terminal on Visor's machine: a Visor shell, or a pane in a Rex session.
public protocol TerminalTransport: Sendable {
  /// The terminal runs in an emulator on the Mac, as a Rex pane does: it keeps its own size and
  /// answers programs' questions itself, and the phone draws a copy.
  var mirrored: Bool { get }

  /// Opens one connection, until the program exits or the connection drops.
  func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error>

  func input(_ text: String) async throws

  /// Types steps into the terminal, as the server encodes and spaces them for agent TUIs.
  func keys(_ steps: [TerminalChatKeyStep]) async throws

  /// Asks for the terminal at the phone's size, once `connect`'s stream has said something: a Rex
  /// pane fits only the stream the phone has open.
  func resize(_ size: TerminalSize) async throws
}

struct TerminalKeySteps: Encodable {
  let steps: [TerminalChatKeyStep]
}

/// A terminal's size in cells, kept within what the server takes.
public struct TerminalSize: Encodable, Equatable, Sendable {
  public let cols: Int
  public let rows: Int

  public init(columns: Int, rows: Int) {
    cols = TerminalContract.clamp(columns, "cols")
    self.rows = TerminalContract.clamp(rows, "rows")
  }
}

extension VisorClient {
  /// A terminal's events as outputs, after `first`, until the program exits. `read` also hears
  /// whether nothing has been read from this connection yet.
  func terminalOutput(
    _ path: String, first: TerminalOutput? = nil,
    read: @escaping @Sendable (_ event: ServerSentEvent, _ opening: Bool) -> TerminalOutput?
  ) -> AsyncThrowingStream<TerminalOutput, any Error> {
    let events = events(path)

    return AsyncThrowingStream { continuation in
      if let first { continuation.yield(first) }

      let task = Task {
        do {
          var opening = true

          for try await event in events {
            guard let output = read(event, opening) else { continue }

            opening = false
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
}

/// What happens to a terminal's connection, for its screen to show.
public enum TerminalLinkEvent: Sendable, Equatable {
  case output(TerminalOutput)
  /// The connection dropped or didn't open, with why when it failed.
  case reconnecting(VisorError?)
  case failed(String)
}

/// Keeps a terminal connected. A dropped connection is opened again after its `Backoff`. It stops
/// when the program exits or Visor refuses the terminal.
public enum TerminalLink {
  public static func follow(
    _ transport: some TerminalTransport,
    size: () -> TerminalSize,
    wait: (Duration) async throws -> Void = { try await Task.sleep(for: $0) },
    receive: (TerminalLinkEvent) -> Void,
    isolation: isolated (any Actor)? = #isolation
  ) async {
    var backoff = Backoff()

    while !Task.isCancelled {
      var problem: VisorError?

      do {
        for try await output in try await transport.connect(size()) {
          guard !Task.isCancelled else { return }

          // A shell says it opened before its stream has said anything, so only what the stream says
          // shows the connection works.
          if output.fromStream { backoff.reset() }

          receive(.output(output))

          if output == .exit { return }
        }
      } catch {
        if Task.isCancelled { return }

        if let refused = refusal(error) { return receive(.failed(refused)) }

        problem = error as? VisorError
      }

      guard !Task.isCancelled else { return }

      receive(.reconnecting(problem))

      do {
        try await wait(backoff.next())
      } catch {
        return
      }
    }
  }

  /// What Visor said when it won't take the terminal, as when it doesn't know it or the owner signed
  /// out, or nil when trying again may work.
  static func refusal(_ error: any Error) -> String? {
    guard let error = error as? VisorError, error.refused else { return nil }

    return error.message
  }
}
