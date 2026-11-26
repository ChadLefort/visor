import Foundation
import Observation
import VisorKit

/// Follows a Rex pane's agent CLI transcript over SSE while Terminal Chat View is open.
@MainActor
@Observable
final class TerminalChatModel {
  private static let defaultLimit = 60
  private static let maxLimit = 1000

  private(set) var snapshot: TerminalChatSnapshot?
  private(set) var items: [TimelineItem] = []
  private(set) var selectedSessionId: String?
  private(set) var error: String?
  private(set) var status: StreamStatus = .connecting
  private(set) var limit = defaultLimit
  private(set) var loadingEarlier = false
  private(set) var earlierAnchor: String?

  @ObservationIgnored private var pendingEarlierAnchor: String?
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var target: (client: VisorClient, session: String, block: String)?

  var connecting: Bool { snapshot == nil && error == nil && status == .connecting }
  var canLoadEarlier: Bool { snapshot?.hasEarlier == true && limit < Self.maxLimit }

  func start(client: VisorClient, session: String, block: String) {
    let changed = target?.session != session || target?.block != block || target?.client.server != client.server

    if changed {
      snapshot = nil
      items = []
      selectedSessionId = nil
      error = nil
      limit = Self.defaultLimit
      loadingEarlier = false
      earlierAnchor = nil
      pendingEarlierAnchor = nil
    } else if stream != nil {
      return
    }

    target = (client, session, block)
    connect()
  }

  func stop() {
    stream?.stop()
    stream = nil
    loadingEarlier = false
  }

  func reconnect() {
    error = nil

    if let stream {
      stream.reconnect()
    } else {
      connect()
    }
  }

  func selectSession(_ id: String) {
    guard id != selectedSessionId else { return }

    selectedSessionId = id
    snapshot = nil
    items = []
    error = nil
    limit = Self.defaultLimit
    loadingEarlier = false
    earlierAnchor = nil
    connect()
  }

  func loadEarlier() {
    guard !loadingEarlier, canLoadEarlier else { return }

    pendingEarlierAnchor = items.first?.id
    limit = min(limit + Self.defaultLimit, Self.maxLimit)
    loadingEarlier = true
    connect()
  }

  func consumeEarlierAnchor() {
    earlierAnchor = nil
  }

  func interrupt(host: TerminalHost) {
    host.session.send((snapshot?.interrupt ?? .escape).bytes)
  }

  func cancel(host: TerminalHost) {
    host.session.send([0x1B])
  }

  private func connect() {
    stream?.stop()
    stream = nil

    guard let target else { return }

    error = nil
    status = .connecting

    let next = RexConnection.chatStream(
      target.client, session: target.session, block: target.block, sessionId: selectedSessionId, limit: limit)

    next.start(
      status: { [weak self] status in
        await MainActor.run { self?.status = status }
      },
      refused: { [weak self] problem in
        await MainActor.run { self?.refused(problem) }
      },
      handle: { [weak self] event in
        guard let snapshot = RexConnection.chatSnapshot(from: event) else { return }

        await MainActor.run { self?.apply(snapshot) }
      })
    stream = next
  }

  private func refused(_ problem: VisorError) {
    stop()
    error = problem.message
  }

  private func apply(_ next: TerminalChatSnapshot) {
    let wasLoadingEarlier = loadingEarlier

    snapshot = next
    items = Timeline.items(next.messages, tools: next.tools)
    error = nil
    loadingEarlier = false
    earlierAnchor = wasLoadingEarlier ? pendingEarlierAnchor : nil
    pendingEarlierAnchor = nil
  }
}
