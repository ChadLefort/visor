import Foundation
import Synchronization

/// How a stream is doing, for the app to show while it reconnects.
public enum StreamStatus: Sendable, Equatable {
  case connecting, connected
  /// The last try got nowhere, which is worth showing. A stream that drops and opens again at once
  /// only says it's connecting.
  case failing(StreamTrouble)

  public var trouble: StreamTrouble? {
    guard case .failing(let trouble) = self else { return nil }

    return trouble
  }
}

/// Why a stream can't connect, and when it tries again.
public struct StreamTrouble: Sendable, Equatable {
  public let problem: VisorError
  /// When it tries again, or nil while it's trying.
  public let retry: Date?
  /// When it last heard from Visor, so a screen can say how old what it shows is.
  public let heard: Date?

  public init(problem: VisorError, retry: Date?, heard: Date?) {
    self.problem = problem
    self.retry = retry
    self.heard = heard
  }
}

/// Keeps a server-sent event stream open: reconnecting with backoff up to 30 seconds, and calling
/// it dead after 15 seconds without a word, not even a ping, as the web app's streams do. It stops
/// for good when Visor refuses the stream, as when the owner signed out.
public final class LiveStream: Sendable {
  public typealias Handler = @Sendable (ServerSentEvent) async -> Void
  public typealias StatusHandler = @Sendable (StreamStatus) async -> Void
  public typealias RefusalHandler = @Sendable (VisorError) async -> Void

  struct Handlers: Sendable {
    let onOpen: @Sendable () async -> Void
    let status: StatusHandler
    let refused: RefusalHandler
    let handle: Handler
  }

  static let firstWait: Duration = .seconds(1)
  static let longestWait: Duration = .seconds(30)

  private let events: @Sendable () -> AsyncThrowingStream<ServerSentEvent, any Error>
  private let host: String
  private let staleAfter: Duration
  private let wait: @Sendable (Duration) async -> Void
  private let task: Mutex<Task<Void, Never>?> = Mutex(nil)
  private let nap = Shared<Task<Void, Never>?>(nil)
  private let attempt = Shared<Task<Ending, Never>?>(nil)
  private let hurry = Shared(false)
  private let open = Shared(false)
  private let handlers = Shared<Handlers?>(nil)
  private let wasRefused = Shared(false)

  public convenience init(client: VisorClient, path: String) {
    self.init(events: { client.events(path) }, host: client.host)
  }

  init(
    events: @escaping @Sendable () -> AsyncThrowingStream<ServerSentEvent, any Error>,
    host: String = "visor.test",
    staleAfter: Duration = .seconds(15),
    wait: @escaping @Sendable (Duration) async -> Void = { try? await Task.sleep(for: $0) }
  ) {
    self.events = events
    self.host = host
    self.staleAfter = staleAfter
    self.wait = wait
  }

  deinit { stop() }

  /// Starts reading. Each connection calls `onOpen` before its first event, and `refused` hears why
  /// Visor won't serve the stream, after which it stays closed until started again.
  public func start(
    onOpen: @escaping @Sendable () async -> Void = {}, status: @escaping StatusHandler = { _ in },
    refused: @escaping RefusalHandler = { _ in }, handle: @escaping Handler
  ) {
    start(Handlers(onOpen: onOpen, status: status, refused: refused, handle: handle))
  }

  /// Drops the connection and opens a new one, which starts with a whole snapshot again.
  public func restart() {
    guard let handlers = handlers.value else { return }

    start(handlers)
  }

  /// Retries now, without waiting out the backoff, as on coming to the front or a network change,
  /// and asks again for a stream Visor refused. A try that hasn't connected yet starts over, since
  /// the network it started on may be gone. An open stream that has gone quiet is dropped once it
  /// has been quiet too long.
  public func reconnect() {
    if wasRefused.value { return restart() }

    hurry.value = true
    nap.value?.cancel()

    if !open.value { attempt.value?.cancel() }
  }

  public func stop() {
    task.withLock {
      $0?.cancel()
      $0 = nil
    }
  }

  private func start(_ given: Handlers) {
    stop()
    self.handlers.value = given
    wasRefused.value = false

    let open = open
    let handlers = Handlers(
      onOpen: given.onOpen,
      status: { status in
        open.value = status == .connected
        await given.status(status)
      }, refused: given.refused, handle: given.handle)

    let events = events
    let host = host
    let staleAfter = staleAfter
    let wait = wait
    let nap = nap
    let attempt = attempt
    let hurry = hurry
    let wasRefused = wasRefused

    task.withLock {
      $0 = Task {
        var backoff = Self.firstWait
        var trouble: StreamTrouble?
        var heard: Date?

        while !Task.isCancelled {
          hurry.value = false
          await handlers.status(
            trouble.map { .failing(StreamTrouble(problem: $0.problem, retry: nil, heard: heard)) } ?? .connecting)

          let reading = Task { await Self.read(events(), staleAfter: staleAfter, handlers: handlers) }

          attempt.value = reading

          let ending = await withTaskCancellationHandler {
            await reading.value
          } onCancel: {
            reading.cancel()
          }

          if Task.isCancelled { return }

          switch ending {
          case .refused(let error):
            wasRefused.value = true

            return await handlers.refused(error)
          case .heard:
            heard = .now
            trouble = nil
            backoff = Self.firstWait
          case .failed(let problem):
            // A try cut short to start again goes again at once.
            if hurry.value { continue }

            backoff = min(backoff * 2, Self.longestWait)
            trouble = StreamTrouble(
              problem: problem ?? .unreachable(host), retry: .now + backoff.timeInterval, heard: heard)
          }

          await handlers.status(trouble.map { .failing($0) } ?? .connecting)

          let pause = Task { [backoff] in await wait(backoff) }

          nap.value = pause

          // A reconnect that came before the nap began has nothing to cancel, so it cuts it short here.
          if hurry.value { pause.cancel() }

          await withTaskCancellationHandler {
            await pause.value
          } onCancel: {
            pause.cancel()
          }
        }
      }
    }
  }

  enum Ending: Equatable {
    case heard
    /// Nothing came, with what went wrong if anything was thrown. Silence on a network that drops
    /// what's sent, like a VPN that's down, throws nothing.
    case failed(VisorError?)
    case refused(VisorError)
  }

  private static func read(
    _ events: AsyncThrowingStream<ServerSentEvent, any Error>, staleAfter: Duration, handlers: Handlers
  ) async -> Ending {
    let heardAt = Shared(ContinuousClock.now)
    let heard = Shared(false)

    await handlers.onOpen()

    return await withTaskGroup(of: Ending.self) { group in
      group.addTask {
        do {
          for try await event in events {
            heardAt.value = .now

            if !heard.value {
              heard.value = true
              await handlers.status(.connected)
            }

            if event.kind != .ping { await handlers.handle(event) }
          }
        } catch let error as VisorError where error.refused {
          return .refused(error)
        } catch {
          return heard.value ? .heard : .failed(error as? VisorError)
        }

        return heard.value ? .heard : .failed(nil)
      }

      group.addTask {
        while !Task.isCancelled {
          let deadline = heardAt.value + staleAfter

          guard (try? await Task.sleep(until: deadline, clock: .continuous)) != nil else { break }

          if heardAt.value + staleAfter <= .now { break }
        }

        return heard.value ? .heard : .failed(nil)
      }

      let ending = await group.next() ?? .failed(nil)

      group.cancelAll()

      return ending
    }
  }
}

extension Duration {
  var timeInterval: TimeInterval {
    let (seconds, attoseconds) = components

    return Double(seconds) + Double(attoseconds) / 1e18
  }
}

final class Shared<Value: Sendable>: Sendable {
  private let lock: Mutex<Value>

  init(_ value: Value) { lock = Mutex(value) }

  var value: Value {
    get { lock.withLock { $0 } }
    set { lock.withLock { $0 = newValue } }
  }
}
