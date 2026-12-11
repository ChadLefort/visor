import Foundation
import Synchronization

final class EventStreamTaskDelegate: NSObject, URLSessionDataDelegate, Sendable {
  private struct State {
    var parser = ServerSentEventParser()
    var finished = false
  }

  private let host: String
  private let continuation: AsyncThrowingStream<ServerSentEvent, any Error>.Continuation
  private let state = Mutex(State())

  init(host: String, continuation: AsyncThrowingStream<ServerSentEvent, any Error>.Continuation) {
    self.host = host
    self.continuation = continuation
  }

  func cancel() {
    state.withLock { $0.finished = true }
  }

  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void
  ) {
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0

    guard status == 200 else {
      let error: VisorError =
        status >= 500
        ? VisorError.answered(status, message: nil, host: host)
        : VisorError(status: status, message: "The stream closed.")

      let finish = state.withLock { state -> Bool in
        guard !state.finished else { return false }

        state.finished = true

        return true
      }

      if finish { continuation.finish(throwing: error) }

      completionHandler(.cancel)

      return
    }

    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    let events = state.withLock { state -> [ServerSentEvent] in
      guard !state.finished else { return [] }

      return state.parser.feed(data)
    }

    for event in events { continuation.yield(event) }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
    let finish = state.withLock { state -> Bool in
      guard !state.finished else { return false }

      state.finished = true

      return true
    }

    guard finish else { return }

    if let error {
      continuation.finish(throwing: VisorError.reaching(host, failed: error) ?? CancellationError())
    } else {
      continuation.finish()
    }
  }
}
