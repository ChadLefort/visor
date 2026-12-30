import Foundation

public enum TerminalOutput: Sendable, Equatable {
  case opened(directory: String)
  case replay(Data)
  case snapshot(Data)
  case data(Data)
  case resize(columns: Int, rows: Int)
  case foreground(TerminalForeground)
  case exit
  case ping

  var fromStream: Bool {
    if case .opened = self { return false }

    return true
  }
}

public struct TerminalForeground: Decodable, Equatable, Sendable {
  public let program: String
  public let folder: String
  public let label: String
  public let busy: Bool

  public init(program: String, folder: String, label: String, busy: Bool) {
    self.program = program
    self.folder = folder
    self.label = label
    self.busy = busy
  }
}

public protocol TerminalTransport: Sendable {
  /// The terminal runs in an emulator on the Mac, as a Rex pane does: it keeps its own size and
  /// answers programs' questions itself, and the phone draws a copy.
  var mirrored: Bool { get }

  func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error>

  func input(_ text: String) async throws

  func keys(_ steps: [TerminalChatKeyStep], message: TerminalChatSent?) async throws

  func sendNow() async throws

  /// Asks for the terminal at the phone's size, once `connect`'s stream has said something: a Rex
  /// pane fits only the stream the phone has open.
  func resize(_ size: TerminalSize) async throws
}

struct TerminalKeySteps: Encodable {
  let steps: [TerminalChatKeyStep]
  let message: TerminalChatSent?
}

public struct TerminalSize: Encodable, Equatable, Sendable {
  public let cols: Int
  public let rows: Int

  public init(columns: Int, rows: Int) {
    cols = TerminalContract.clamp(columns, "cols")
    self.rows = TerminalContract.clamp(rows, "rows")
  }
}

extension VisorClient {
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
            if event.kind == .ping {
              continuation.yield(.ping)

              continue
            }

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

public enum TerminalLinkEvent: Sendable, Equatable {
  case output(TerminalOutput)
  case reconnecting(VisorError?)
  case failed(String)
}

public enum TerminalLink {
  public static func follow(
    _ transport: some TerminalTransport,
    size: () -> TerminalSize,
    staleAfter: Duration? = nil,
    wait: (Duration) async throws -> Void = { try await Task.sleep(for: $0) },
    receive: (TerminalLinkEvent) -> Void,
    isolation: isolated (any Actor)? = #isolation
  ) async {
    let staleAfter = staleAfter ?? .milliseconds(Contract.shared.eventStream.staleMs)
    var backoff = Backoff()

    while !Task.isCancelled {
      var problem: VisorError?

      do {
        for try await output in endingWhenSilent(try await transport.connect(size()), for: staleAfter) {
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

  // oxlint-disable-next-line visor/comments -- a quiet terminal sends nothing but the server's pings
  /// Ends a stream that stops saying anything, as one does whose network is gone. Only a stream that has pinged can
  /// be told from a quiet terminal.
  private static func endingWhenSilent(
    _ outputs: AsyncThrowingStream<TerminalOutput, any Error>, for limit: Duration
  ) -> AsyncThrowingStream<TerminalOutput, any Error> {
    AsyncThrowingStream { continuation in
      let reading = Task {
        let pulse = StreamPulse()
        var watch: Task<Void, Never>?

        defer { watch?.cancel() }

        do {
          for try await output in outputs {
            pulse.beat()

            if output == .ping, watch == nil {
              watch = Task { if await pulse.fallsSilent(for: limit) { continuation.finish() } }
            }

            continuation.yield(output)
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }

      continuation.onTermination = { _ in reading.cancel() }
    }
  }

  static func refusal(_ error: any Error) -> String? {
    guard let error = error as? VisorError, error.refused else { return nil }

    return error.message
  }
}
