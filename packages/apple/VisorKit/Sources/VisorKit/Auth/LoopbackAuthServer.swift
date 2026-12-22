import Foundation
import Network
import Synchronization

public enum LoopbackAuthError: LocalizedError, Sendable, Equatable {
  case failedToStart
  case timedOut
  case invalidCallback

  public var errorDescription: String? {
    switch self {
    case .failedToStart:
      "Couldn't start the local sign-in listener. Try again."
    case .timedOut:
      "Sign-in timed out while waiting for your browser. Try again."
    case .invalidCallback:
      "Visor didn't return a sign-in claim. Try again."
    }
  }
}

public final class LoopbackAuthServer: Sendable {
  private let host: LoopbackHost

  public init(theme: VisorTheme = .oneDark, timeout: Duration = MobileAuthCallback.loopbackTimeout) {
    host = LoopbackHost(theme: theme, timeout: timeout)
  }

  public func start() async throws -> URL {
    try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        host.start(continuation)
      }
    } onCancel: {
      host.cancel()
    }
  }

  public func waitForCallback() async throws -> MobileAuthCallback {
    try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        host.waitForCallback(continuation)
      }
    } onCancel: {
      host.cancel()
    }
  }

  public func cancel() {
    host.cancel()
  }
}

private final class LoopbackHost: @unchecked Sendable {
  private struct ActiveConnection {
    let connection: NWConnection
    var buffer = Data()
  }

  private let queue = DispatchQueue(label: "com.visor.auth.loopback")
  private let theme: VisorTheme
  private let timeout: Duration
  private var listener: NWListener?
  private var port: UInt16 = 0
  private var active: [ObjectIdentifier: ActiveConnection] = [:]
  private var readyContinuation: CheckedContinuation<URL, any Error>?
  private var callbackContinuation: CheckedContinuation<MobileAuthCallback, any Error>?
  private var bufferedResult: Result<MobileAuthCallback, any Error>?
  private var timeoutTimer: (any DispatchSourceTimer)?
  private var finished = false

  init(theme: VisorTheme, timeout: Duration) {
    self.theme = theme
    self.timeout = timeout
  }

  func start(_ continuation: CheckedContinuation<URL, any Error>) {
    queue.async { [weak self] in
      guard let self, !self.finished, self.listener == nil else {
        continuation.resume(throwing: CancellationError())

        return
      }

      self.readyContinuation = continuation
      self.startListener()
    }
  }

  private func startListener() {
    let parameters = NWParameters.tcp

    parameters.allowLocalEndpointReuse = false
    parameters.acceptLocalOnly = true
    parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)

    do {
      let listener = try NWListener(using: parameters)

      self.listener = listener
      listener.stateUpdateHandler = { [weak self] state in self?.handleListenerState(state) }
      listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
      listener.start(queue: queue)
    } catch {
      failAll(LoopbackAuthError.failedToStart)
    }
  }

  func waitForCallback(_ continuation: CheckedContinuation<MobileAuthCallback, any Error>) {
    queue.async {
      if let result = self.bufferedResult {
        self.bufferedResult = nil
        continuation.resume(with: result)

        return
      }

      if self.finished {
        continuation.resume(throwing: CancellationError())

        return
      }

      self.callbackContinuation = continuation
    }
  }

  func cancel() {
    queue.async { self.failAll(CancellationError()) }
  }

  private func handleListenerState(_ state: NWListener.State) {
    switch state {
    case .ready:
      guard let rawPort = listener?.port?.rawValue, let url = MobileAuthCallback.loopbackURL(port: rawPort) else {
        failAll(LoopbackAuthError.failedToStart)

        return
      }

      port = rawPort
      scheduleTimeout()
      readyContinuation?.resume(returning: url)
      readyContinuation = nil
    case .failed:
      failAll(LoopbackAuthError.failedToStart)
    case .cancelled:
      failAll(CancellationError())
    default:
      break
    }
  }

  private func scheduleTimeout() {
    let timer = DispatchSource.makeTimerSource(queue: queue)

    timer.schedule(deadline: .now() + Self.dispatchInterval(for: timeout))
    timer.setEventHandler { [weak self] in
      self?.failAll(LoopbackAuthError.timedOut)
    }
    timeoutTimer = timer
    timer.resume()
  }

  private func accept(_ connection: NWConnection) {
    guard !finished else {
      connection.cancel()

      return
    }

    let id = ObjectIdentifier(connection)

    active[id] = ActiveConnection(connection: connection)
    connection.start(queue: queue)
    receiveNext(id: id)
  }

  private func receiveNext(id: ObjectIdentifier) {
    guard let entry = active[id] else { return }

    entry.connection.receive(minimumIncompleteLength: 1, maximumLength: LoopbackAuthHTTP.maxRequestBytes) {
      [weak self] chunk, _, isComplete, error in
      self?.handleReceive(id: id, chunk: chunk, isComplete: isComplete, error: error)
    }
  }

  private func handleReceive(id: ObjectIdentifier, chunk: Data?, isComplete: Bool, error: NWError?) {
    guard var entry = active[id] else { return }

    if let chunk, !chunk.isEmpty { entry.buffer.append(chunk) }

    active[id] = entry

    let outcome = LoopbackAuthHTTP.parse(entry.buffer, port: port)

    switch outcome {
    case .incomplete:
      if isComplete || error != nil {
        dropConnection(id)
      } else {
        receiveNext(id: id)
      }
    case .notFound, .methodNotAllowed, .tooLarge, .malformed:
      sendAndClose(id: id, data: LoopbackAuthHTTP.response(for: outcome, theme: theme))
    case .callback(let callback):
      completeOneShot(id: id, outcome: outcome, result: .success(callback))
    case .missingParameters:
      completeOneShot(id: id, outcome: outcome, result: .failure(LoopbackAuthError.invalidCallback))
    }
  }

  private func completeOneShot(
    id: ObjectIdentifier, outcome: LoopbackAuthHTTPRequest, result: Result<MobileAuthCallback, any Error>
  ) {
    guard !finished else {
      dropConnection(id)

      return
    }

    finished = true
    timeoutTimer?.cancel()
    timeoutTimer = nil
    listener?.stateUpdateHandler = nil
    listener?.newConnectionHandler = nil
    listener?.cancel()
    listener = nil

    for (otherId, other) in active where otherId != id {
      other.connection.cancel()
      active.removeValue(forKey: otherId)
    }

    sendAndClose(id: id, data: LoopbackAuthHTTP.response(for: outcome, theme: theme))
    deliver(result)
  }

  private func sendAndClose(id: ObjectIdentifier, data: Data) {
    guard let entry = active.removeValue(forKey: id) else { return }

    let connection = entry.connection
    let queue = self.queue

    connection.send(
      content: data,
      contentContext: .finalMessage,
      isComplete: true,
      completion: .contentProcessed { _ in
        let closed = Mutex(false)
        let closeOnce: @Sendable () -> Void = {
          let shouldClose = closed.withLock { already in
            if already { return false }

            already = true

            return true
          }

          if shouldClose { connection.cancel() }
        }

        queue.asyncAfter(deadline: .now() + .seconds(2), execute: closeOnce)
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1) { _, _, _, _ in closeOnce() }
      }
    )
  }

  private func dropConnection(_ id: ObjectIdentifier) {
    active.removeValue(forKey: id)?.connection.cancel()
  }

  private func failAll(_ error: any Error) {
    guard !finished else { return }

    finished = true
    timeoutTimer?.cancel()
    timeoutTimer = nil
    listener?.stateUpdateHandler = nil
    listener?.newConnectionHandler = nil
    listener?.cancel()
    listener = nil

    for entry in active.values { entry.connection.cancel() }

    active.removeAll()

    if let ready = readyContinuation {
      readyContinuation = nil
      ready.resume(throwing: error)
    }

    deliver(.failure(error))
  }

  private func deliver(_ result: Result<MobileAuthCallback, any Error>) {
    if let continuation = callbackContinuation {
      callbackContinuation = nil
      continuation.resume(with: result)
    } else {
      bufferedResult = result
    }
  }

  private static func dispatchInterval(for duration: Duration) -> DispatchTimeInterval {
    let (seconds, attoseconds) = duration.components
    let millis = seconds * 1_000 + attoseconds / 1_000_000_000_000_000

    return .milliseconds(Int(max(1, min(millis, Int64(Int.max)))))
  }
}
