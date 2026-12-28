import AppKit
import Foundation
import VisorKit
import os

final class BrowserRelayLink {
  static let shared = BrowserRelayLink()

  private final class ActiveSession {
    let tab: BrowserTab
    let listenerToken: UUID
    var answersDialogs = false
    private(set) var switchedOn: Set<String> = []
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

    func noteSwitch(_ method: String, params: [String: JSONValue]?) {
      guard let enabled = params?["enabled"]?.bool else { return }

      if enabled { switchedOn.insert(method) } else { switchedOn.remove(method) }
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

  func drives(_ tab: BrowserTab) -> Bool { sessions.values.contains { $0.tab === tab } }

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

    // oxlint-disable-next-line visor/comments -- what the server keeps when this stream drops
    // The server forgets its sessions when the stream drops, so none of them would be closed or answer an alert.
    stream.start(
      status: { [weak self] status in if status != .connected { await self?.closeAllSessions() } },
      handle: { event in if let command = BrowserRelayCommand(event) { sent.yield(command) } })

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

      let targets = BrowserTabRegistry.shared.targets()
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
    guard let tab = BrowserTabRegistry.shared.tab(id: targetId), let devTools = try? tab.ensureDevTools() else {
      await sendError(requestId: requestId, error: "target-unavailable", client: client)
      return
    }

    closeSession(sessionId)

    let host = hostID
    let token = devTools.addListener(
      onEvent: { [weak self] method, paramsData in
        guard BrowserRelayWire.passesOn(method), let self, let active = self.sessions[sessionId] else { return }

        guard
          let body = try? BrowserRelayWire.encodeRawEvent(
            host: host, sessionId: sessionId, method: method, paramsJSON: paramsData)
        else { return }

        active.enqueue { try? await client.sendBrowserRelayEvent(body) }
      },
      onDetached: { [weak self] in
        guard let self, let active = self.sessions[sessionId] else { return }

        self.closeSession(sessionId)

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

    guard BrowserRelayWire.admits(method) else {
      await sendError(
        requestId: requestId, error: "Visor doesn't let agents change downloads or permissions.", client: client)
      return
    }

    // oxlint-disable-next-line visor/comments -- which DevTools sessions hear about a page's dialogs
    // DevTools tells a page's dialogs to whoever turned its page events on, and those sessions answer them.
    if method == "Page.enable" {
      active.answersDialogs = true
      active.tab.holdDialogs(true)
    }

    if method == "Page.handleJavaScriptDialog", active.tab.answerDialog(accepted: params?["accept"]?.bool == true) {
      if let body = try? BrowserRelayWire.encodeRawResultReply(
        host: hostID, requestId: requestId, resultJSON: Data("{}".utf8))
      {
        active.enqueue { try? await client.sendBrowserRelayReply(body) }
      }

      return
    }

    active.noteSwitch(method, params: params)

    do {
      let resultJSON = try await devTools.sendRaw(method: method, params: params, cdpSessionId: cdpSessionId)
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

  private func sendError(requestId: String, error: String, client: VisorClient) async {
    if let body = try? BrowserRelayWire.encodeErrorReply(host: hostID, requestId: requestId, error: error) {
      try? await client.sendBrowserRelayReply(body)
    }
  }

  private func closeSession(_ sessionId: String) {
    guard let closed = sessions.removeValue(forKey: sessionId) else { return }

    closed.stop()

    let others = sessions.values.filter { $0.tab === closed.tab }

    if !others.contains(where: \.answersDialogs) { closed.tab.holdDialogs(false) }

    switchOff(closed.switchedOn.subtracting(others.flatMap(\.switchedOn)), on: closed.tab)
  }

  // oxlint-disable-next-line visor/comments -- what DevTools forgets when a session of its own ends
  // DevTools undoes what a session turned on when it ends, but a tab's sessions here share one, which goes on.
  private func switchOff(_ methods: Set<String>, on tab: BrowserTab) {
    guard !methods.isEmpty, let devTools = try? tab.ensureDevTools() else { return }

    for method in methods {
      Task { _ = try? await devTools.sendRaw(method: method, params: ["enabled": .bool(false)], cdpSessionId: nil) }
    }
  }

  private func closeAllSessions() {
    for id in sessions.keys { closeSession(id) }
  }
}
