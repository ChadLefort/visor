import AppKit
import Foundation
import VisorKit
import os

final class BrowserRelayLink {
  static let shared = BrowserRelayLink()

  private final class ActiveSession {
    let tab: BrowserTab
    let listenerToken: UUID
    var lock = BrowserRelayLock()
    private var postChain: Task<Void, Never>?

    init(tab: BrowserTab, listenerToken: UUID) {
      self.tab = tab
      self.listenerToken = listenerToken
    }

    func enqueue(_ work: @escaping @MainActor () async -> Void) {
      let previous = postChain
      postChain = Task { @MainActor in
        await previous?.value
        await work()
      }
    }

    func stop() {
      tab.removeDevToolsListener(listenerToken)
    }
  }

  private let hostID = UUID()
  private var client: VisorClient?
  private var awake = true
  private var task: Task<Void, Never>?
  private var sessions: [String: ActiveSession] = [:]
  private var observers: [NSObjectProtocol] = []

  private init() {
    let workspace = NSWorkspace.shared.notificationCenter
    let center = NotificationCenter.default

    observers.append(
      workspace.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.setAwake(false) }
      })
    observers.append(
      workspace.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.setAwake(true) }
      })
    observers.append(
      center.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.setAwake(false) }
      })
  }

  func attach(_ next: VisorClient?) {
    if client === next, task != nil || next == nil { return }

    client = next
    restart()
  }

  private func setAwake(_ value: Bool) {
    guard awake != value else { return }

    awake = value
    restart()
  }

  private func restart() {
    task?.cancel()
    task = nil
    closeAllSessions()

    guard awake, let client, CEFRuntime.shared.isBundled else { return }

    task = Task { [weak self] in
      await self?.run(client: client)
    }
  }

  private func run(client: VisorClient) async {
    let host = hostID
    let (commands, sent) = AsyncStream<BrowserRelayCommand>.makeStream()
    let stream = client.browserRelayCommands(host: host)

    stream.start { event in
      if let command = BrowserRelayCommand(event) { sent.yield(command) }
    }

    defer {
      stream.stop()
      sent.finish()
      closeAllSessions()
    }

    for await command in commands {
      guard !Task.isCancelled else { break }

      Task { @MainActor [weak self] in
        await self?.handle(command, client: client)
      }
    }
  }

  private func handle(_ command: BrowserRelayCommand, client: VisorClient) async {
    switch command.kind {
    case .list:
      guard let requestId = command.requestId else { return }

      let targets = BrowserTabRegistry.shared.targets().filter { BrowserRelayLock.allows(page: $0.url) }
      if let body = try? BrowserRelayWire.encodeTargetsReply(host: hostID, requestId: requestId, targets: targets) {
        try? await client.sendBrowserRelayReply(body)
      }

    case .open:
      guard let requestId = command.requestId, let sessionId = command.sessionId, let targetId = command.targetId else {
        return
      }

      await handleOpen(requestId: requestId, sessionId: sessionId, targetId: targetId, client: client)

    case .send:
      guard let requestId = command.requestId, let sessionId = command.sessionId, let method = command.method else {
        return
      }

      await handleSend(
        requestId: requestId, sessionId: sessionId, method: method, params: command.params,
        cdpSessionId: command.cdpSessionId, client: client)

    case .close:
      guard let sessionId = command.sessionId else { return }

      closeSession(sessionId)
    }
  }

  private func handleOpen(
    requestId: String, sessionId: String, targetId: String, client: VisorClient
  ) async {
    guard let tab = BrowserTabRegistry.shared.tab(id: targetId), let target = tab.relayTarget,
      BrowserRelayLock.allows(page: target.url), let devTools = try? tab.ensureDevTools()
    else {
      await sendError(requestId: requestId, error: "target-unavailable", client: client)
      return
    }

    closeSession(sessionId)

    let host = hostID
    let token = devTools.addListener(
      onEvent: { [weak self, weak devTools] method, paramsData in
        guard let self, let active = self.sessions[sessionId] else { return }

        switch active.lock.passes(method, paramsData) {
        case .forward: break
        case .withhold: return
        case .detach(let child): return devTools?.post("Target.detachFromTarget", ["sessionId": child]) ?? ()
        }

        guard
          let body = try? BrowserRelayWire.encodeRawEvent(
            host: host, sessionId: sessionId, method: method, paramsJSON: paramsData)
        else { return }

        active.enqueue { try? await client.sendBrowserRelayEvent(body) }
      },
      onDetached: { [weak self] in
        guard let self, let active = self.sessions.removeValue(forKey: sessionId) else { return }

        guard let body = try? BrowserRelayWire.encodeDetachedEvent(host: host, sessionId: sessionId) else { return }

        active.enqueue { try? await client.sendBrowserRelayEvent(body) }
      })

    sessions[sessionId] = ActiveSession(tab: tab, listenerToken: token)

    if let body = try? BrowserRelayWire.encodeRawResultReply(
      host: host, requestId: requestId, resultJSON: Data(#"{"ok":true}"#.utf8))
    {
      try? await client.sendBrowserRelayReply(body)
    }
  }

  private func handleSend(
    requestId: String, sessionId: String, method: String, params: [String: JSONValue]?,
    cdpSessionId: String?, client: VisorClient
  ) async {
    guard let active = sessions[sessionId], let devTools = try? active.tab.ensureDevTools() else {
      await sendError(requestId: requestId, error: "session-closed", client: client)
      return
    }

    do {
      let resultJSON = try await run(method, params ?? [:], in: cdpSessionId, of: active, devTools)
      let host = hostID
      let payload = try BrowserRelayWire.encodeRawResultReply(
        host: host, requestId: requestId, resultJSON: resultJSON)

      let body: Data
      if payload.count > BrowserRelayLimits.replyBytes {
        body = try BrowserRelayWire.encodeErrorReply(
          host: host, requestId: requestId, error: BrowserRelayLimits.tooLargeError)
      } else {
        body = payload
      }

      active.enqueue { try? await client.sendBrowserRelayReply(body) }
    } catch {
      let message = String(error.localizedDescription.prefix(500))
      if let body = try? BrowserRelayWire.encodeErrorReply(host: hostID, requestId: requestId, error: message) {
        active.enqueue { try? await client.sendBrowserRelayReply(body) }
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- a page can navigate while a DevTools command is on its way
  /// Looks at the address again afterwards, so nothing is answered from an extension's page that arrived meanwhile.
  private func run(
    _ method: String, _ params: [String: JSONValue], in frame: String?, of active: ActiveSession,
    _ devTools: CEFDevToolsClient
  ) async throws -> Data {
    try active.lock.check(method, params, frame: frame, at: try await address(of: frame, in: active, devTools))

    let result = try await devTools.sendRaw(method: method, params: params, cdpSessionId: frame)

    active.lock.answered(method, frame: frame, with: result)

    if method != "Page.navigate" {
      guard BrowserRelayLock.allows(page: try await address(of: frame, in: active, devTools)) else {
        throw BrowserRelayLock.Refusal.page
      }
    }

    return result
  }

  private func address(
    of frame: String?, in active: ActiveSession, _ devTools: CEFDevToolsClient
  ) async throws -> String {
    guard let frame else { return active.tab.relayTarget?.url ?? "" }

    struct Info: Decodable {
      struct Target: Decodable { let url: String }

      let targetInfo: Target
    }

    let info = try await devTools.sendRaw(method: "Target.getTargetInfo", params: nil, cdpSessionId: frame)

    return try JSONDecoder().decode(Info.self, from: info).targetInfo.url
  }

  private func sendError(requestId: String, error: String, client: VisorClient) async {
    if let body = try? BrowserRelayWire.encodeErrorReply(host: hostID, requestId: requestId, error: error) {
      try? await client.sendBrowserRelayReply(body)
    }
  }

  private func closeSession(_ sessionId: String) {
    sessions.removeValue(forKey: sessionId)?.stop()
  }

  private func closeAllSessions() {
    let all = sessions
    sessions.removeAll()
    for active in all.values { active.stop() }
  }
}
