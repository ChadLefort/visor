import Foundation
import Synchronization

/// How a stream is doing, for the app to show while it reconnects.
public enum StreamStatus: Sendable, Equatable {
  case connecting, connected, reconnecting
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
  private let staleAfter: Duration
  private let wait: @Sendable (Duration) async -> Void
  private let task: Mutex<Task<Void, Never>?> = Mutex(nil)
  private let nap = Shared<Task<Void, Never>?>(nil)
  private let handlers = Shared<Handlers?>(nil)
  private let wasRefused = Shared(false)

  public convenience init(client: VisorClient, path: String) {
    self.init(events: { client.events(path) })
  }

  init(
    events: @escaping @Sendable () -> AsyncThrowingStream<ServerSentEvent, any Error>,
    staleAfter: Duration = .seconds(15),
    wait: @escaping @Sendable (Duration) async -> Void = { try? await Task.sleep(for: $0) }
  ) {
    self.events = events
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
  /// and asks again for a stream Visor refused. An open stream that has gone quiet is dropped once
  /// it has been quiet too long.
  public func reconnect() {
    if wasRefused.value { return restart() }

    nap.value?.cancel()
  }

  public func stop() {
    task.withLock {
      $0?.cancel()
      $0 = nil
    }
  }

  private func start(_ handlers: Handlers) {
    stop()
    self.handlers.value = handlers
    wasRefused.value = false

    let events = events
    let staleAfter = staleAfter
    let wait = wait
    let nap = nap
    let wasRefused = wasRefused

    task.withLock {
      $0 = Task {
        var backoff = Self.firstWait

        while !Task.isCancelled {
          await handlers.status(backoff == Self.firstWait ? .connecting : .reconnecting)

          let ending = await Self.read(events(), staleAfter: staleAfter, handlers: handlers)

          if Task.isCancelled { return }

          if case .refused(let error) = ending {
            wasRefused.value = true

            return await handlers.refused(error)
          }

          backoff = ending == .heard ? Self.firstWait : min(backoff * 2, Self.longestWait)
          await handlers.status(.reconnecting)

          let pause = Task { [backoff] in await wait(backoff) }

          nap.value = pause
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
    case heard, silent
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
        } catch {}

        return heard.value ? .heard : .silent
      }

      group.addTask {
        while !Task.isCancelled {
          let deadline = heardAt.value + staleAfter

          guard (try? await Task.sleep(until: deadline, clock: .continuous)) != nil else { break }

          if heardAt.value + staleAfter <= .now { break }
        }

        return heard.value ? .heard : .silent
      }

      let ending = await group.next() ?? .silent

      group.cancelAll()

      return ending
    }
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
