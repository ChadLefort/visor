import Foundation

struct CDPTarget: Decodable, Sendable {
  let id: String
  let type: String
  let title: String
  let url: String
  let webSocketDebuggerUrl: String?
}

enum CDPError: LocalizedError {
  case unavailable
  case noTarget
  case invalidReply
  case commandFailed(String)

  var errorDescription: String? {
    switch self {
    case .unavailable: "The embedded browser isn't ready."
    case .noTarget: "Couldn't find the browser tab."
    case .invalidReply: "Unexpected response from the browser."
    case .commandFailed(let message): message
    }
  }
}

enum CDPClient {
  static func targets(port: Int) async throws -> [CDPTarget] {
    guard let url = URL(string: "http://127.0.0.1:\(port)/json/list") else { throw CDPError.unavailable }

    let (data, response) = try await URLSession.shared.data(from: url)
    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw CDPError.unavailable }

    return try JSONDecoder().decode([CDPTarget].self, from: data).filter { $0.type == "page" }
  }

  static func findTarget(port: Int, url: URL?, title: String?, marker: String?) async throws -> CDPTarget {
    let list = try await targets(port: port)

    if let marker, let exact = list.first(where: { $0.title == marker }) { return exact }

    if let url {
      let target = url.absoluteString
      if let exact = list.first(where: { $0.url == target }) { return exact }
      if let prefix = list.first(where: { $0.url.hasPrefix(target) || target.hasPrefix($0.url) }) { return prefix }
    }

    if let title, !title.isEmpty, let match = list.first(where: { $0.title == title }) { return match }

    if let first = list.first { return first }

    throw CDPError.noTarget
  }

  static func connect(to target: CDPTarget) throws -> CDPConnection {
    guard
      let wsString = target.webSocketDebuggerUrl,
      let wsURL = URL(string: wsString),
      wsURL.host == "127.0.0.1"
    else { throw CDPError.unavailable }

    return CDPConnection(url: wsURL)
  }
}

final class CDPConnection {
  private let task: URLSessionWebSocketTask
  private var nextID = 0
  private var pending: [Int: CheckedContinuation<Data, Error>] = [:]
  private var eventWaiters: [String: CheckedContinuation<Data, Error>] = [:]
  private var reader: Task<Void, Never>?
  private var closed = false

  init(url: URL) {
    task = URLSession.shared.webSocketTask(with: url)
    task.maximumMessageSize = 32 * 1024 * 1024
    task.resume()
    reader = Task { [weak self] in await self?.readLoop() }
  }

  @discardableResult
  func send(_ method: String, params: [String: Any] = [:]) async throws -> [String: Any] {
    guard !closed else { throw CDPError.unavailable }

    nextID += 1
    let id = nextID
    let payload: [String: Any] = ["id": id, "method": method, "params": params]
    let data = try JSONSerialization.data(withJSONObject: payload)
    guard let text = String(data: data, encoding: .utf8) else { throw CDPError.invalidReply }

    let replyData: Data = try await withCheckedThrowingContinuation { continuation in
      pending[id] = continuation
      task.send(.string(text)) { [weak self] error in
        if let error {
          Task { @MainActor [weak self] in
            if let waiter = self?.pending.removeValue(forKey: id) { waiter.resume(throwing: error) }
          }
        }
      }
    }

    return (try JSONSerialization.jsonObject(with: replyData) as? [String: Any]) ?? [:]
  }

  func nextEvent(_ method: String) async throws -> [String: Any] {
    guard !closed else { throw CDPError.unavailable }

    let eventData: Data = try await withCheckedThrowingContinuation { continuation in
      eventWaiters[method] = continuation
    }

    return (try JSONSerialization.jsonObject(with: eventData) as? [String: Any]) ?? [:]
  }

  func close() {
    guard !closed else { return }

    closed = true
    reader?.cancel()
    reader = nil
    task.cancel(with: .normalClosure, reason: nil)

    let pendingCopy = pending
    pending.removeAll()
    for waiter in pendingCopy.values { waiter.resume(throwing: CancellationError()) }

    let eventsCopy = eventWaiters
    eventWaiters.removeAll()
    for waiter in eventsCopy.values { waiter.resume(throwing: CancellationError()) }
  }

  private func readLoop() async {
    while !Task.isCancelled && !closed {
      do {
        let message = try await task.receive()
        let text: String
        switch message {
        case .string(let s): text = s
        case .data(let d): text = String(decoding: d, as: UTF8.self)
        @unknown default: continue
        }

        guard
          let data = text.data(using: .utf8),
          let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { continue }

        if let id = object["id"] as? Int, let waiter = pending.removeValue(forKey: id) {
          if let err = object["error"] as? [String: Any], let msg = err["message"] as? String {
            waiter.resume(throwing: CDPError.commandFailed(msg))
          } else {
            let result = object["result"] as? [String: Any] ?? [:]
            let resultData = (try? JSONSerialization.data(withJSONObject: result)) ?? Data("{}".utf8)
            waiter.resume(returning: resultData)
          }
        } else if let method = object["method"] as? String,
          let waiter = eventWaiters.removeValue(forKey: method)
        {
          let params = object["params"] as? [String: Any] ?? [:]
          let paramsData = (try? JSONSerialization.data(withJSONObject: params)) ?? Data("{}".utf8)
          waiter.resume(returning: paramsData)
        }
      } catch {
        close()
        return
      }
    }
  }
}
