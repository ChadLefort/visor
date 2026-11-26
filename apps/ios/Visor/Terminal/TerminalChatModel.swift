import Foundation
import Observation
import VisorKit

/// Follows a Rex pane's agent CLI transcript over SSE while Terminal Chat View is open.
@MainActor
@Observable
final class TerminalChatModel {
  private static let defaultLimit = 100
  private static let maxLimit = 600

  private(set) var snapshot: TerminalChatSnapshot?
  private(set) var items: [TimelineItem] = []
  private(set) var error: String?
  private(set) var status: StreamStatus = .connecting
  private(set) var limit = defaultLimit
  private(set) var loadingEarlier = false
  private(set) var earlierAnchor: String?
  private(set) var earlierRevision = 0
  private(set) var selectedSessionId: String?

  @ObservationIgnored private var pendingAnchorCandidates: [String] = []
  @ObservationIgnored private var stream: LiveStream?
  @ObservationIgnored private var target: (client: VisorClient, session: String, block: String)?

  var connecting: Bool { snapshot == nil && error == nil && status == .connecting }
  var canLoadEarlier: Bool { snapshot?.hasEarlier == true && limit < Self.maxLimit }

  func start(client: VisorClient, session: String, block: String) {
    let changed = target?.session != session || target?.block != block || target?.client.server != client.server

    if changed {
      snapshot = nil
      items = []
      error = nil
      limit = Self.defaultLimit
      loadingEarlier = false
      earlierAnchor = nil
      pendingAnchorCandidates = []
      selectedSessionId = nil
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

  func loadEarlier() {
    guard !loadingEarlier, canLoadEarlier else { return }

    pendingAnchorCandidates = Self.anchorCandidates(from: items)
    limit = min(limit + Self.defaultLimit, Self.maxLimit)
    loadingEarlier = true
    connect(keepStatus: true)
  }

  func selectSession(_ sessionId: String?) {
    guard selectedSessionId != sessionId else { return }

    selectedSessionId = sessionId
    limit = Self.defaultLimit
    loadingEarlier = false
    earlierAnchor = nil
    pendingAnchorCandidates = []
    connect(keepStatus: true)
  }

  func consumeEarlierAnchor() {
    earlierAnchor = nil
  }

  func interrupt(host: TerminalHost) {
    host.session.send((snapshot?.interrupt ?? .escape).bytes)
  }

  func approve(host: TerminalHost) {
    host.session.send([0x0D])
  }

  func cancel(host: TerminalHost) {
    host.session.send([0x1B])
  }

  private func connect(keepStatus: Bool = false) {
    stream?.stop()
    stream = nil

    guard let target else { return }

    error = nil
    if !keepStatus { status = .connecting }

    let next = RexConnection.chatStream(
      target.client, session: target.session, block: target.block, sessionId: selectedSessionId, limit: limit)

    next.start(
      status: { [weak self] status in
        await MainActor.run {
          guard let self else { return }

          // Avoid flashing the connection banner while silently re-opening SSE for pagination.
          if self.loadingEarlier && status == .connecting { return }

          self.status = status
        }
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
    let nextItems = Timeline.items(next.messages, tools: next.tools)

    snapshot = next
    if nextItems != items { items = nextItems }
    error = nil
    loadingEarlier = false

    if wasLoadingEarlier {
      let existingIds = Set(nextItems.map(\.id))

      earlierAnchor = pendingAnchorCandidates.first(where: { existingIds.contains($0) })
      earlierRevision += 1
    } else {
      earlierAnchor = nil
    }

    pendingAnchorCandidates = []
  }

  /// Picks stable item IDs right at the top of the current page. Preferring plain messages avoids
  /// losing the anchor when a leading tool batch merges with earlier tool calls.
  private static func anchorCandidates(from items: [TimelineItem]) -> [String] {
    var candidates: [String] = []

    for item in items.prefix(3) {
      if case .message = item { candidates.append(item.id) }
    }

    for item in items.prefix(3) where !candidates.contains(item.id) {
      candidates.append(item.id)
    }

    return candidates
  }
}
