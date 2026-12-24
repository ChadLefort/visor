import AppKit
import VisorKit

enum CDPError: LocalizedError {
  case unavailable
  case invalidReply
  case commandFailed(String)

  var errorDescription: String? {
    switch self {
    case .unavailable: "The embedded browser isn't ready."
    case .invalidReply: "Unexpected response from the browser."
    case .commandFailed(let message): message
    }
  }
}

final class CEFDevToolsClient {
  private struct Listener {
    let onEvent: (String, Data) -> Void
    let onDetached: () -> Void
  }

  private struct Session {
    let root: String
    var receive: (String) -> Void
  }

  private struct EncodedCommand: Encodable {
    let id: Int
    let method: String
    let params: [String: JSONValue]?
    let sessionId: String?
  }

  private let tabHandle: UnsafeMutableRawPointer
  private var observerHandle: UnsafeMutableRawPointer?
  private var selfBox: Unmanaged<CEFDevToolsClient>?
  private var nextID = 0
  private var pending: [Int: CheckedContinuation<Data, Error>] = [:]
  private var eventWaiters: [UUID: (method: String, continuation: CheckedContinuation<Data, Error>)] = [:]
  private var listeners: [UUID: Listener] = [:]
  private var sessions: [String: Session] = [:]
  private var target: String?
  private var closed = false
  private static let encoder = JSONEncoder()

  init?(tabHandle: UnsafeMutableRawPointer) {
    self.tabHandle = tabHandle
    let box = Unmanaged.passRetained(self)
    selfBox = box

    let handle = CEFRuntime.shared.attachDevTools(
      tabHandle,
      onMessage: { user, bytes, length in
        MainActor.assumeIsolated {
          guard let user, let bytes, length > 0 else { return }

          let client = Unmanaged<CEFDevToolsClient>.fromOpaque(user).takeUnretainedValue()
          client.handleMessage(Data(bytes: bytes, count: length))
        }
      },
      onDetached: { user in
        MainActor.assumeIsolated {
          guard let user else { return }

          let client = Unmanaged<CEFDevToolsClient>.fromOpaque(user).takeUnretainedValue()
          client.handleDetached()
        }
      },
      userData: box.toOpaque())

    guard let handle else {
      selfBox?.release()
      selfBox = nil
      return nil
    }

    observerHandle = handle
  }

  @discardableResult
  func send(_ method: String, params: [String: Any] = [:]) async throws -> [String: Any] {
    guard !closed else { throw CDPError.unavailable }

    nextID += 1
    let id = nextID
    let payload: [String: Any] = ["id": id, "method": method, "params": params]
    let json = try JSONSerialization.data(withJSONObject: payload)
    let replyData = try await sendEncoded(id: id, json: json)

    return (try JSONSerialization.jsonObject(with: replyData) as? [String: Any]) ?? [:]
  }

  // oxlint-disable-next-line visor/comments -- the callback of a second animation frame runs once Chromium has handed on the first
  func drawn() async throws {
    try await send(
      "Runtime.evaluate",
      params: [
        "expression": "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))",
        "awaitPromise": true,
      ])
  }

  func sendRaw(
    method: String, params: [String: JSONValue]?, cdpSessionId: String?
  ) async throws -> Data {
    guard !closed else { throw CDPError.unavailable }

    nextID += 1
    let id = nextID
    let json = try Self.encoder.encode(
      EncodedCommand(id: id, method: method, params: params, sessionId: cdpSessionId))

    return try await sendEncoded(id: id, json: json)
  }

  // oxlint-disable-next-line visor/comments -- the DevTools protocol gives each attached session its own domains and message ids
  /// Attaches to the page once more, so what this session turns on stays apart from what listeners and an agent see.
  /// `receive` takes its messages as they came, with those of the frames and workers it attaches to.
  func openSession(_ receive: @escaping (String) -> Void) async throws -> String {
    let info = try await send("Target.getTargetInfo")["targetInfo"] as? [String: Any]

    guard let page = info?["targetId"] as? String else { throw CDPError.invalidReply }

    target = page

    let reply = try await send("Target.attachToTarget", params: ["targetId": page, "flatten": true])

    guard let id = reply["sessionId"] as? String else { throw CDPError.invalidReply }

    sessions[id] = Session(root: id, receive: receive)

    return id
  }

  func closeSession(_ id: String) {
    for (key, session) in sessions where session.root == id { sessions[key]?.receive = { _ in } }

    Task {
      _ = try? await send("Target.detachFromTarget", params: ["sessionId": id])
      sessions = sessions.filter { $0.value.root != id }
    }
  }

  func post(_ message: String) {
    if !closed { _ = CEFRuntime.shared.sendDevTools(tabHandle, json: Data(message.utf8)) }
  }

  func post(_ method: String, _ params: [String: Any], session: String? = nil) {
    nextID += 1

    var payload: [String: Any] = ["id": nextID, "method": method, "params": params]

    if let session { payload["sessionId"] = session }

    if let json = try? JSONSerialization.data(withJSONObject: payload) { post(String(decoding: json, as: UTF8.self)) }
  }

  func nextEvent(_ method: String) async throws -> [String: Any] {
    guard !closed else { throw CDPError.unavailable }

    let token = UUID()
    let eventData: Data = try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        if closed {
          continuation.resume(throwing: CDPError.unavailable)
        } else {
          eventWaiters[token] = (method, continuation)
        }
      }
    } onCancel: {
      Task { @MainActor [weak self] in
        if let removed = self?.eventWaiters.removeValue(forKey: token) {
          removed.continuation.resume(throwing: CancellationError())
        }
      }
    }

    return (try JSONSerialization.jsonObject(with: eventData) as? [String: Any]) ?? [:]
  }

  func addListener(
    onEvent: @escaping (String, Data) -> Void, onDetached: @escaping () -> Void
  ) -> UUID {
    let token = UUID()
    listeners[token] = Listener(onEvent: onEvent, onDetached: onDetached)
    return token
  }

  func removeListener(_ token: UUID) {
    listeners.removeValue(forKey: token)
  }

  func invalidate() {
    guard !closed else { return }

    closed = true

    if let observerHandle {
      CEFRuntime.shared.detachDevTools(observerHandle)
      self.observerHandle = nil
    }

    finishWaiters(with: CDPError.unavailable)

    let copy = listeners
    listeners.removeAll()
    sessions = [:]
    for listener in copy.values { listener.onDetached() }

    selfBox?.release()
    selfBox = nil
  }

  private func sendEncoded(id: Int, json: Data) async throws -> Data {
    try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        guard !closed else {
          continuation.resume(throwing: CDPError.unavailable)
          return
        }

        pending[id] = continuation
        if !CEFRuntime.shared.sendDevTools(tabHandle, json: json) {
          pending.removeValue(forKey: id)
          continuation.resume(throwing: CDPError.unavailable)
        }
      }
    } onCancel: {
      Task { @MainActor [weak self] in
        if let waiter = self?.pending.removeValue(forKey: id) {
          waiter.resume(throwing: CancellationError())
        }
      }
    }
  }

  private func handleMessage(_ data: Data) {
    guard !closed, let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }

    if delivered(object, data) { return }

    if let id = object["id"] as? Int, let waiter = pending.removeValue(forKey: id) {
      if let err = object["error"] as? [String: Any] {
        let message = (err["message"] as? String) ?? "DevTools command failed."
        waiter.resume(throwing: CDPError.commandFailed(message))
      } else {
        let result = object["result"] ?? [String: Any]()
        let encoded = (try? JSONSerialization.data(withJSONObject: result)) ?? Data("{}".utf8)
        waiter.resume(returning: encoded)
      }

      return
    }

    guard let method = object["method"] as? String else { return }

    let params = object["params"] ?? [String: Any]()
    let encoded = (try? JSONSerialization.data(withJSONObject: params)) ?? Data("{}".utf8)

    for (token, waiter) in eventWaiters where waiter.method == method {
      eventWaiters.removeValue(forKey: token)
      waiter.continuation.resume(returning: encoded)
    }

    for listener in listeners.values { listener.onEvent(method, encoded) }
  }

  private func delivered(_ object: [String: Any], _ data: Data) -> Bool {
    let params = object["params"] as? [String: Any]
    let attached = params?["sessionId"] as? String

    guard let id = object["sessionId"] as? String else {
      switch object["method"] as? String {
      case "Target.attachedToTarget":
        return target != nil && (params?["targetInfo"] as? [String: Any])?["targetId"] as? String == target
      case "Target.detachedFromTarget": return attached.map { sessions[$0] != nil } ?? false
      default: return false
      }
    }

    guard let session = sessions[id] else { return false }

    if let attached {
      switch object["method"] as? String {
      case "Target.attachedToTarget": sessions[attached] = session
      case "Target.detachedFromTarget": sessions[attached] = nil
      default: break
      }
    }

    session.receive(String(decoding: data, as: UTF8.self))

    return true
  }

  private func handleDetached() {
    invalidate()
  }

  private func finishWaiters(with error: Error) {
    let pendingCopy = pending
    pending.removeAll()
    for waiter in pendingCopy.values { waiter.resume(throwing: error) }

    let eventsCopy = eventWaiters
    eventWaiters.removeAll()
    for waiter in eventsCopy.values { waiter.continuation.resume(throwing: error) }
  }
}

final class BrowserTabRegistry {
  static let shared = BrowserTabRegistry()

  private struct Box {
    weak var tab: BrowserTab?
  }

  private var entries: [String: Box] = [:]

  private init() {}

  func register(_ tab: BrowserTab) {
    entries[tab.relayTargetID] = Box(tab: tab)
  }

  func unregister(_ targetID: String) {
    entries.removeValue(forKey: targetID)
  }

  func tab(id: String) -> BrowserTab? {
    if let tab = entries[id]?.tab { return tab }

    entries.removeValue(forKey: id)
    return nil
  }

  func tab(holding view: NSView) -> BrowserTab? {
    entries.values.lazy.compactMap(\.tab).first { view.isDescendant(of: $0.hosts.page) }
  }

  func reload(sharing context: BrowserContext?) {
    for tab in tabs(sharing: context) where tab.address != nil { tab.reload() }
  }

  func tabs(sharing context: BrowserContext?) -> [BrowserTab] {
    entries.values.compactMap(\.tab).filter { $0.context === context }
  }

  func targets() -> [BrowserRelayTarget] {
    var live: [BrowserRelayTarget] = []
    var dead: [String] = []

    for (id, box) in entries {
      if let tab = box.tab, let target = tab.relayTarget {
        live.append(target)
      } else {
        dead.append(id)
      }
    }

    for id in dead { entries.removeValue(forKey: id) }

    return live
  }
}
