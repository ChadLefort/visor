import Foundation
import VisorKit
import os

// oxlint-disable-next-line visor/comments -- Chromium only takes an extension over its DevTools pipe, never from a page
/// Chromium's developer tools for the whole browser, over two file descriptors inside this app instead of a port.
final class ExtensionPipe {
  static let shared = ExtensionPipe()

  struct Message {
    let method: String
    let params: [String: Any]
    let session: String?
  }

  var heard: ((Message) -> Void)?
  private(set) var isReserved = false
  private var toChromium: Int32 = -1
  private var fromChromium: Int32 = -1
  private var sent = 0
  private var waiting: [Int: (session: String?, reply: CheckedContinuation<Data, any Error>)] = [:]

  private init() {}

  // oxlint-disable-next-line visor/comments -- Chromium's --remote-debugging-pipe reads 3 and writes 4, and takes no others
  /// Chromium always uses descriptors 3 and 4, so this has to run before anything else in the app opens a file.
  func reserve() {
    guard fcntl(3, F_GETFD) < 0, fcntl(4, F_GETFD) < 0 else {
      return Log.browser.error("Extensions can't start, as the app already uses descriptors 3 and 4")
    }

    var commands: [Int32] = [0, 0]
    var replies: [Int32] = [0, 0]

    guard pipe(&commands) == 0, pipe(&replies) == 0 else { return }

    let high = [commands[0], commands[1], replies[0], replies[1]].map { fcntl($0, F_DUPFD_CLOEXEC, 20) }

    for descriptor in commands + replies { close(descriptor) }

    for (from, to) in [(high[0], Int32(3)), (high[3], 4)] {
      dup2(from, to)
      _ = fcntl(to, F_SETFD, FD_CLOEXEC)
      close(from)
    }

    toChromium = high[1]
    fromChromium = high[2]
    _ = fcntl(toChromium, F_SETNOSIGPIPE, 1)
    isReserved = true
  }

  func listen() {
    let descriptor = fromChromium

    Thread.detachNewThread { Self.read(descriptor) }
  }

  @discardableResult
  func send(_ method: String, _ params: [String: Any] = [:], session: String? = nil) async throws -> [String: Any] {
    let data = try await withCheckedThrowingContinuation { reply in
      let id = post(method, params, session: session)

      waiting[id] = (session, reply)
    }

    return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
  }

  @discardableResult
  func post(_ method: String, _ params: [String: Any] = [:], session: String? = nil) -> Int {
    sent += 1

    var message: [String: Any] = ["id": sent, "method": method, "params": params]

    if let session { message["sessionId"] = session }

    if var bytes = try? JSONSerialization.data(withJSONObject: message) {
      bytes.append(0)
      write(bytes)
    }

    return sent
  }

  private func write(_ bytes: Data) {
    bytes.withUnsafeBytes { buffer in
      var done = 0

      while done < buffer.count {
        let wrote = Darwin.write(toChromium, buffer.baseAddress?.advanced(by: done), buffer.count - done)

        guard wrote > 0 || errno == EINTR else { return }

        done += max(0, wrote)
      }
    }
  }

  private nonisolated static func read(_ descriptor: Int32) {
    var unread = Data()
    var chunk = [UInt8](repeating: 0, count: 1 << 16)

    while true {
      let count = Darwin.read(descriptor, &chunk, chunk.count)

      if count < 0, errno == EINTR { continue }

      guard count > 0 else { return }

      unread.append(contentsOf: chunk[..<count])

      while let end = unread.firstIndex(of: 0) {
        let message = Data(unread[..<end])

        unread = Data(unread[(end + 1)...])
        DispatchQueue.main.async { shared.received(message) }
      }
    }
  }

  private func received(_ data: Data) {
    guard let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }

    if let id = message["id"] as? Int {
      guard let waiter = waiting.removeValue(forKey: id) else { return }

      if let problem = (message["error"] as? [String: Any])?["message"] as? String {
        waiter.reply.resume(throwing: CDPError.commandFailed(problem))
      } else {
        let result = try? JSONSerialization.data(withJSONObject: message["result"] ?? [String: Any]())

        waiter.reply.resume(returning: result ?? Data("{}".utf8))
      }

      return
    }

    guard let method = message["method"] as? String else { return }

    let params = message["params"] as? [String: Any] ?? [:]

    if method == "Target.detachedFromTarget", let ended = params["sessionId"] as? String { forget(ended) }

    heard?(Message(method: method, params: params, session: message["sessionId"] as? String))
  }

  private func forget(_ session: String) {
    for (id, waiter) in waiting where waiter.session == session {
      waiting[id] = nil
      waiter.reply.resume(throwing: CDPError.unavailable)
    }
  }
}
