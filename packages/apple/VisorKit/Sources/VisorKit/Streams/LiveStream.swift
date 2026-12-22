import Foundation
import Synchronization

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

public struct StreamTrouble: Sendable, Equatable {
  public let problem: VisorError
  public let retry: Date?
  public let heard: Date?

  public init(problem: VisorError, retry: Date?, heard: Date?) {
    self.problem = problem
    self.retry = retry
    self.heard = heard
  }
}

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

  private let events: @Sendable () -> AsyncThrowingStream<ServerSentEvent, any Error>
  private let host: String
  private let path: String
  private let staleAfter: Duration
  private let wait: @Sendable (Duration) async -> Void
  private let task: Mutex<Task<Void, Never>?> = Mutex(nil)
  private let nap = Shared<Task<Void, Never>?>(nil)
  private let attempt = Shared<Task<Ending, Never>?>(nil)
  private let hurry = Shared(false)
  private let open = Shared(false)
  private let handlers = Shared<Handlers?>(nil)
  private let wasRefused = Shared(false)

  public convenience init(
    client: VisorClient, path: String, headers: [String: String] = [:], staleAfter: Duration? = nil
  ) {
    self.init(
      events: { client.events(path, headers: headers) }, host: client.host, path: Log.safePath(path),
      staleAfter: staleAfter ?? .milliseconds(Contract.shared.eventStream.staleMs))
  }

  init(
    events: @escaping @Sendable () -> AsyncThrowingStream<ServerSentEvent, any Error>,
    host: String = "visor.test",
    path: String = "/stream",
    staleAfter: Duration = .milliseconds(Contract.shared.eventStream.staleMs),
    wait: @escaping @Sendable (Duration) async -> Void = { try? await Task.sleep(for: $0) }
  ) {
    self.events = events
    self.host = host
    self.path = path
    self.staleAfter = staleAfter
    self.wait = wait
  }

  deinit { stop() }

  public func start(
    onOpen: @escaping @Sendable () async -> Void = {}, status: @escaping StatusHandler = { _ in },
    refused: @escaping RefusalHandler = { _ in }, handle: @escaping Handler
  ) {
    start(Handlers(onOpen: onOpen, status: status, refused: refused, handle: handle))
  }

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
    let hadTask = task.withLock {
      let running = $0 != nil

      $0?.cancel()
      $0 = nil

      return running
    }

    if hadTask { Log.stream.debug("closed \(self.path, privacy: .public)") }
  }

  private func start(_ given: Handlers) {
    stop()
    self.handlers.value = given
    wasRefused.value = false

    let open = open
    let path = path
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
        var backoff = Backoff()
        var trouble: StreamTrouble?
        var heard: Date?

        while !Task.isCancelled {
          hurry.value = false
          Log.stream.debug("connecting \(path, privacy: .public)")
          await handlers.status(
            trouble.map { .failing(StreamTrouble(problem: $0.problem, retry: nil, heard: heard)) } ?? .connecting)

          let reading = Task { await Self.read(events(), path: path, staleAfter: staleAfter, handlers: handlers) }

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
            Diagnostics.recordError(
              error, category: .stream, area: Log.area(forPath: path), context: "refused \(path)")

            return await handlers.refused(error)
          case .heard(let reason):
            heard = .now
            trouble = nil
            backoff.reset()
            Diagnostics.breadcrumb(.stream, "disconnected", data: ["path": path, "reason": reason])
          case .failed(let problem):
            if hurry.value {
              Log.stream.info("reconnecting \(path, privacy: .public) reason=hurry")
              continue
            }

            Self.reportFailure(problem, path: path)
            trouble = StreamTrouble(problem: problem ?? .unreachable(host), retry: nil, heard: heard)
          }

          let delay = backoff.next()

          Log.stream.debug(
            "reconnect \(path, privacy: .public) in \(Int(delay.timeInterval * 1000))ms")
          trouble = trouble.map { StreamTrouble(problem: $0.problem, retry: .now + delay.timeInterval, heard: heard) }
          await handlers.status(trouble.map { .failing($0) } ?? .connecting)

          let pause = Task { await wait(delay) }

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

  private static func reportFailure(_ problem: VisorError?, path: String) {
    if let problem, problem.kind == .offline {
      Log.stream.info("stream offline \(path, privacy: .public)")
    } else {
      Diagnostics.recordFailure(
        category: .stream,
        area: Log.area(forPath: path),
        kind: problem.map(Log.errorType) ?? "stream.silent",
        code: problem?.status ?? 0,
        message: "stream failed \(path)"
      )
    }
  }

  enum Ending: Equatable {
    case heard(String)
    /// Nothing came, with what went wrong if anything was thrown. Silence on a network that drops
    /// what's sent, like a VPN that's down, throws nothing.
    case failed(VisorError?)
    case refused(VisorError)
  }

  private static func read(
    _ events: AsyncThrowingStream<ServerSentEvent, any Error>, path: String, staleAfter: Duration, handlers: Handlers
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
              Diagnostics.breadcrumb(.stream, "connected", data: ["path": path])
              await handlers.status(.connected)
            }

            if event.kind != .ping { await handlers.handle(event) }
          }
        } catch let error as VisorError where error.refused {
          return .refused(error)
        } catch {
          return heard.value ? .heard(Log.errorType(error)) : .failed(error as? VisorError)
        }

        return heard.value ? .heard("eof") : .failed(nil)
      }

      group.addTask {
        while !Task.isCancelled {
          let deadline = heardAt.value + staleAfter

          guard (try? await Task.sleep(until: deadline, clock: .continuous)) != nil else { break }

          if heardAt.value + staleAfter <= .now { break }
        }

        return heard.value ? .heard("stale") : .failed(nil)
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
