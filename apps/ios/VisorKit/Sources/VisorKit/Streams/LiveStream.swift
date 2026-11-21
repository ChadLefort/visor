import Foundation
import Synchronization

/// How a stream is doing, for the app to show while it reconnects.
public enum StreamStatus: Sendable, Equatable {
  case connecting, connected, reconnecting
}

/// Keeps a server-sent event stream open: reconnecting with backoff up to 30 seconds, and calling
/// it dead after 15 seconds without a word, not even a ping, as the web app's streams do.
public final class LiveStream: Sendable {
  public typealias Handler = @Sendable (ServerSentEvent) async -> Void
  public typealias StatusHandler = @Sendable (StreamStatus) async -> Void

  private let client: VisorClient
  private let path: String
  private let task: Mutex<Task<Void, Never>?> = Mutex(nil)
  private let woken = Shared(false)

  public static let staleAfter: Duration = .seconds(15)
  public static let maxBackoff: Duration = .seconds(30)

  public init(client: VisorClient, path: String) {
    self.client = client
    self.path = path
  }

  deinit { stop() }

  /// Starts reading; each opened connection begins with `onOpen`, before its first event.
  private let handlers: Shared<(onOpen: @Sendable () async -> Void, status: StatusHandler, handle: Handler)?> = Shared(
    nil)

  /// Drops the connection and opens a new one, which starts with a whole snapshot again.
  public func restart() {
    guard let handlers = handlers.value else { return }

    start(onOpen: handlers.onOpen, status: handlers.status, handle: handlers.handle)
  }

  public func start(
    onOpen: @escaping @Sendable () async -> Void = {}, status: @escaping StatusHandler = { _ in },
    handle: @escaping Handler
  ) {
    stop()
    handlers.value = (onOpen, status, handle)

    let client = client
    let path = path
    let woken = woken

    task.withLock {
      $0 = Task {
        var backoff: Duration = .seconds(1)

        while !Task.isCancelled {
          await status(backoff == .seconds(1) ? .connecting : .reconnecting)

          let heard = await Self.read(client: client, path: path, onOpen: onOpen, status: status, handle: handle)

          if Task.isCancelled { return }

          backoff = heard ? .seconds(1) : min(backoff * 2, Self.maxBackoff)
          await status(.reconnecting)

          // A wake, like the app coming back to the front, retries at once.
          let until = ContinuousClock.now + backoff

          woken.value = false

          while ContinuousClock.now < until, !woken.value, !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(250))
          }
        }
      }
    }
  }

  /// Reopens now if the stream is down or quiet, as on coming to the front or a network change.
  public func reconnect() {
    woken.value = true
  }

  public func stop() {
    task.withLock {
      $0?.cancel()
      $0 = nil
    }
  }

  // Reads one connection until it ends, fails or goes quiet. Whether it heard anything.
  private static func read(
    client: VisorClient, path: String, onOpen: @escaping @Sendable () async -> Void, status: @escaping StatusHandler,
    handle: @escaping Handler
  ) async -> Bool {
    let heardAt = Shared(ContinuousClock.now)
    let heard = Shared(false)

    await onOpen()

    await withTaskGroup(of: Void.self) { group in
      group.addTask {
        do {
          for try await event in client.events(path) {
            heardAt.value = .now

            if !heard.value {
              heard.value = true
              await status(.connected)
            }

            if event.event != "ping" { await handle(event) }
          }
        } catch {}
      }

      group.addTask {
        while !Task.isCancelled {
          try? await Task.sleep(for: .seconds(5))

          if ContinuousClock.now - heardAt.value > staleAfter { return }
        }
      }

      await group.next()
      group.cancelAll()
    }

    return heard.value
  }
}

/// A value several tasks read and write, behind a lock.
final class Shared<Value: Sendable>: Sendable {
  private let lock: Mutex<Value>

  init(_ value: Value) { lock = Mutex(value) }

  var value: Value {
    get { lock.withLock { $0 } }
    set { lock.withLock { $0 = newValue } }
  }
}
